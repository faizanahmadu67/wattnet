"""Power logger: samples the hardware energy counters, adds them up for the current
boot and writes /run/wattnet/live.json for the app. Runs as root because
Linux lets only root read the RAPL energy counters. Standard library only."""
import argparse
import glob
import json
import os
import signal
import sys
import time
import traceback

INTERVAL = 1            # seconds between samples
MAX_GAP = 60            # a longer gap is not trusted (the counters may have wrapped twice)
MAX_WATTS = 500         # anything above this is a counter glitch
CHARGER_EFFICIENCY = 0.88  # assumed; used only for the wall socket estimate
SERIES_STEP = 5         # seconds between stored graph points
SERIES_LEN = 720        # one hour of graph points
SAVE_EVERY = 30
MAX_APPS = 200          # program names are chosen by users, so their list is limited
# real network hardware: wired, Wi-Fi, mobile, USB and Bluetooth tethering. Loopback, Docker and VPN
# tunnels are left out so the same bytes are not counted twice.
NET_PREFIXES = ("en", "eth", "wl", "ww", "usb", "bnep")


def read(path, default=None):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read().strip()
    except OSError:
        return default


def num(path, scale=1.0):
    try:
        return float(read(path)) / scale
    except (TypeError, ValueError):
        return None


class Machine:
    """All reading of /sys and /proc. `root` lets the tests use a fake tree."""

    def __init__(self, root="/"):
        self.root = root

    def p(self, path):
        return os.path.join(self.root, path.lstrip("/"))

    def boot_id(self):
        return read(self.p("/proc/sys/kernel/random/boot_id"), "unknown")

    def uptime(self):
        return float(read(self.p("/proc/uptime"), "0").split()[0])

    def rapl(self):
        """{domain name: (energy in uJ, wrap value)}; empty if not readable."""
        out = {}
        for d in sorted(glob.glob(self.p("/sys/class/powercap/intel-rapl:*"))):
            name, energy = read(d + "/name"), num(d + "/energy_uj")
            wrap = num(d + "/max_energy_range_uj")
            if name and energy is not None and wrap:
                name = "package" if name.startswith("package") else name
                key, n = name, 1
                while key in out:  # second CPU socket
                    n += 1
                    key = f"{name}-{n}"
                out[key] = (energy, wrap)
        return out

    def power_supply(self):
        ac, batteries = None, []
        for d in sorted(glob.glob(self.p("/sys/class/power_supply/*"))):
            kind = read(d + "/type")
            if kind == "Mains":
                ac = bool(ac) or read(d + "/online") == "1"
            elif kind == "Battery" and read(d + "/scope") != "Device":  # not mice etc.
                volts = num(d + "/voltage_now", 1e6)
                watts = num(d + "/power_now", 1e6)
                if watts is None:
                    amps = num(d + "/current_now", 1e6)
                    watts = abs(amps) * volts if amps is not None and volts else None
                batteries.append({
                    "name": os.path.basename(d),
                    "status": read(d + "/status", "Unknown"),
                    "percent": num(d + "/capacity"),
                    "watts": abs(watts) if watts is not None else None,
                    "volts": volts,
                    "now_wh": num(d + "/energy_now", 1e6),
                    "full_wh": num(d + "/energy_full", 1e6),
                    "design_wh": num(d + "/energy_full_design", 1e6),
                    "cycles": num(d + "/cycle_count"),
                    "charge_limit": num(d + "/charge_control_end_threshold"),
                })
        return ac, batteries

    def hardware(self):
        temps, fans = {}, {}
        for h in sorted(glob.glob(self.p("/sys/class/hwmon/hwmon*"))):
            chip = read(h + "/name", "?")
            for f in sorted(glob.glob(h + "/temp*_input")):
                value = num(f, 1000)
                label = read(f.replace("_input", "_label")) or os.path.basename(f)[:-6]
                if value and value > 0:
                    temps[f"{chip} {label}"] = value
            for f in sorted(glob.glob(h + "/fan*_input")):
                value = num(f)
                if value is not None:
                    fans[f"{chip} {os.path.basename(f)[:-6]}"] = value
        freqs = [v for v in (num(f, 1000) for f in glob.glob(
            self.p("/sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq"))) if v]
        brightness = None
        for b in glob.glob(self.p("/sys/class/backlight/*")):
            cur, top = num(b + "/brightness"), num(b + "/max_brightness")
            if cur is not None and top:
                brightness = 100 * cur / top
                break
        limits = [num(self.p(f"/sys/class/powercap/{z}/constraint_{i}_power_limit_uw"), 1e6)
                  for i in (0, 1) for z in ("intel-rapl:0", "intel-rapl-mmio:0")]
        pl1 = [v for v in limits[:2] if v]
        pl2 = [v for v in limits[2:] if v]
        load = read(self.p("/proc/loadavg"), "").split()[:3]
        return {
            "temps": temps, "fans": fans,
            "freq_avg_mhz": sum(freqs) / len(freqs) if freqs else None,
            "freq_max_mhz": max(freqs) if freqs else None,
            "brightness": brightness,
            "profile": read(self.p("/sys/firmware/acpi/platform_profile")) or read(self.p(
                "/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference")),
            "governor": read(self.p("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor")),
            "limit_long_w": min(pl1) if pl1 else None,
            "limit_short_w": min(pl2) if pl2 else None,
            "throttles": num(self.p(
                "/sys/devices/system/cpu/cpu0/thermal_throttle/package_throttle_count")),
            "load": load,
        }

    def memory(self):
        """RAM and swap in bytes; None if the kernel does not say."""
        values = {}
        for line in read(self.p("/proc/meminfo"), "").split("\n"):
            name, _, rest = line.partition(":")
            if rest.split():
                values[name] = int(rest.split()[0]) * 1024
        if "MemTotal" not in values or "MemAvailable" not in values:
            return None
        return {"used": values["MemTotal"] - values["MemAvailable"], "total": values["MemTotal"],
                "swap_used": values.get("SwapTotal", 0) - values.get("SwapFree", 0),
                "swap_total": values.get("SwapTotal", 0)}

    def gpus(self):
        """Intel and AMD graphics. AMD reports how busy it is; for Intel only the time asleep is
        known ("idle_ms"). NVIDIA is read by the app, its driver has no such files."""
        out = []
        for card in sorted(glob.glob(self.p("/sys/class/drm/card[0-9]*"))):
            if "-" in os.path.basename(card):  # a screen connector, not a card
                continue
            vendor = read(card + "/device/vendor")
            if vendor not in ("0x8086", "0x1002"):
                continue
            idle = None
            for name in ("gt/gt0/rc6_residency_ms", "power/rc6_residency_ms",
                         "device/tile0/gt0/gtidle/idle_residency_ms"):
                idle = num(f"{card}/{name}")
                if idle is not None:
                    break
            out.append({"name": "Intel graphics" if vendor == "0x8086" else "AMD graphics",
                        "card": os.path.basename(card), "percent": num(card + "/device/gpu_busy_percent"),
                        "idle_ms": idle, "mem_used": num(card + "/device/mem_info_vram_used"),
                        "mem_total": num(card + "/device/mem_info_vram_total")})
        return out

    def network(self):
        """{interface: (bytes received, bytes sent)} since the interface appeared.
        Read through PID 1: the service runs with PrivateNetwork, so its own view is empty."""
        text = read(self.p("/proc/1/net/dev")) or read(self.p("/proc/net/dev"), "")
        out = {}
        for line in text.split("\n"):
            name, sep, rest = line.partition(":")
            name, values = name.strip(), rest.split()
            if sep and name.startswith(NET_PREFIXES) and len(values) >= 9:
                out[name] = (int(values[0]), int(values[8]))
        return out

    def cpu_ticks(self):
        """(busy, total) clock ticks of all CPUs since boot."""
        v = [int(x) for x in read(self.p("/proc/stat"), "cpu 0 0 0 0 0").split("\n")[0].split()[1:9]]
        idle = v[3] + (v[4] if len(v) > 4 else 0)
        return sum(v) - idle, sum(v)

    def process_ticks(self):
        """{(pid, start time): (name, cpu ticks)}"""
        out = {}
        for path in glob.glob(self.p("/proc/[0-9]*/stat")):
            text = read(path)
            if not text:
                continue
            name = text[text.find("(") + 1:text.rfind(")")]
            if name.startswith("kworker/"):
                name = "kernel workers"
            rest = text[text.rfind(")") + 2:].split()
            out[(path.split("/")[-2], rest[19])] = (name, int(rest[11]) + int(rest[12]))
        return out


def counter_delta(new, old, wrap):
    """Energy used between two readings of a counter that restarts at `wrap`."""
    return new - old if new >= old else new + wrap - old


def gpu_usage(prev, cur):
    """The cards of this reading, with busy time worked out from idle time where needed."""
    before = {g["card"]: g for g in (prev or {}).get("gpus", [])}
    out = []
    for card in cur.get("gpus", []):
        percent = card["percent"]
        old = before.get(card["card"], {}).get("idle_ms")
        if percent is None and old is not None and card["idle_ms"] is not None:
            ms = (cur["mono"] - prev["mono"]) * 1000
            if ms > 0 and card["idle_ms"] >= old:
                percent = max(0.0, min(100.0, 100 * (1 - (card["idle_ms"] - old) / ms)))
        out.append({"name": card["name"], "percent": percent,
                    "mem_used": card["mem_used"], "mem_total": card["mem_total"]})
    return out


def system_power(domain_watts, batteries):
    """Best available figure for the whole laptop: (watts, where it comes from)."""
    draining = [b["watts"] for b in batteries if b["status"] == "Discharging" and b["watts"]]
    if draining:
        return sum(draining), "battery sensor (measured)"
    if domain_watts.get("psys"):
        return domain_watts["psys"], "platform sensor (psys)"
    parts = [w for k, w in domain_watts.items() if k.startswith(("package", "dram"))]
    if parts:
        return sum(parts), "CPU + RAM only (screen, disk etc. NOT included)"
    return None, "no sensor available"


def new_totals(boot_id, uptime):
    return {
        "boot_id": boot_id, "boot_time": time.time() - uptime,
        "tracking_since": time.time(), "untracked_start_s": uptime,
        "tracked_s": 0.0, "sleep_s": 0.0, "gap_s": 0.0, "sleep_battery_wh": 0.0,
        "total_wh": 0.0, "wall_wh": 0.0, "domain_wh": {},
        "ac_s": 0.0, "ac_wh": 0.0, "battery_s": 0.0, "battery_wh": 0.0,
        "charged_wh": 0.0,
        "min_w": None, "max_w": None, "max_at": None,
        "hours": {}, "apps_wh": {}, "series": [],
        "net_rx": 0, "net_tx": 0, "net_last": {}, "net_hours": {}, "net_series": [],
        "usage_series": [],
    }


class Logger:
    def __init__(self, machine, totals):
        self.m = machine
        self.t = totals
        self.prev = None
        self.now = {}

    def snapshot(self):
        ac, batteries = self.m.power_supply()
        return {
            "mono": time.monotonic(),              # stops while asleep
            "boot": time.clock_gettime(time.CLOCK_BOOTTIME),  # keeps running
            "rapl": self.m.rapl(), "ac": ac, "batteries": batteries,
            "cpu": self.m.cpu_ticks(), "procs": self.m.process_ticks(),
            "net": self.m.network(), "ram": self.m.memory(), "gpus": self.m.gpus(),
        }

    def step(self, cur):
        prev, self.prev = self.prev, cur
        self.now = {"ac": cur["ac"], "batteries": cur["batteries"], "domain_w": {},
                    "total_w": None, "wall_w": None, "source": "waiting for second sample",
                    "cpu_percent": None, "apps_w": {},
                    "net_down_bps": None, "net_up_bps": None,
                    "net_interfaces": sorted(cur.get("net", {})),
                    "ram": cur.get("ram"), "gpus": gpu_usage(prev, cur)}
        self.traffic(prev, cur)
        self.usage(prev, cur)
        if prev is None:
            return
        t = self.t
        dt = cur["boot"] - prev["boot"]
        slept = dt - (cur["mono"] - prev["mono"])
        if slept > 2:
            t["sleep_s"] += slept
            t["gap_s"] += max(dt - slept, 0)
            before = {b["name"]: b for b in prev["batteries"]}
            for b in cur["batteries"]:
                old = before.get(b["name"], {}).get("now_wh")
                if old is not None and b["now_wh"] is not None and old > b["now_wh"]:
                    t["sleep_battery_wh"] += old - b["now_wh"]
            return
        if dt <= 0 or dt > MAX_GAP:
            t["gap_s"] += max(dt, 0)
            return

        watts, joules = {}, {}
        for name, (energy, wrap) in cur["rapl"].items():
            if name in prev["rapl"]:
                j = counter_delta(energy, prev["rapl"][name][0], wrap) / 1e6
                if 0 <= j / dt <= MAX_WATTS:
                    joules[name], watts[name] = j, j / dt
        total, source = system_power(watts, cur["batteries"])
        busy = cur["cpu"][0] - prev["cpu"][0]
        ticks = cur["cpu"][1] - prev["cpu"][1]
        self.now.update(domain_w=watts, total_w=total, source=source,
                        cpu_percent=100 * busy / ticks if ticks > 0 else None)
        for name, j in joules.items():
            t["domain_wh"][name] = t["domain_wh"].get(name, 0) + j / 3600
        self.apps(prev, cur, busy, joules, dt)
        if total is None:
            t["gap_s"] += dt
            return

        wh = total * dt / 3600
        charging = sum(b["watts"] or 0 for b in cur["batteries"] if b["status"] == "Charging")
        on_battery = cur["ac"] is False or source.startswith("battery")
        wall = 0.0 if on_battery else (total + charging) / CHARGER_EFFICIENCY
        self.now["wall_w"] = wall
        t["tracked_s"] += dt
        t["total_wh"] += wh
        t["wall_wh"] += wall * dt / 3600
        t["charged_wh"] += charging * dt / 3600
        side = "battery" if on_battery else "ac"
        t[side + "_s"] += dt
        t[side + "_wh"] += wh
        if t["min_w"] is None or total < t["min_w"]:
            t["min_w"] = total
        if t["max_w"] is None or total > t["max_w"]:
            t["max_w"], t["max_at"] = total, time.time()
        hour = time.strftime("%Y-%m-%d %H:00")
        t["hours"][hour] = t["hours"].get(hour, 0) + wh
        stamp = round(time.time())
        if not t["series"] or stamp - t["series"][-1][0] >= SERIES_STEP:
            t["series"] = (t["series"] + [[stamp, round(total, 1),
                                           round(watts.get("package", 0), 1)]])[-SERIES_LEN:]

    def traffic(self, prev, cur):
        """Add up downloaded and uploaded bytes. The counters are kept by the kernel, so
        traffic from before the service started or during a gap is not lost."""
        t = self.t
        rx = tx = 0      # everything new, for the totals
        live_rx = live_tx = 0  # only what moved since a reading we have seen
        for name, (got, sent) in cur.get("net", {}).items():
            last = t["net_last"].get(name)
            old_rx, old_tx = last or (0, 0)
            d_rx = got - old_rx if got >= old_rx else got  # smaller means it was reset
            d_tx = sent - old_tx if sent >= old_tx else sent
            rx, tx = rx + d_rx, tx + d_tx
            if last:
                live_rx, live_tx = live_rx + d_rx, live_tx + d_tx
            t["net_last"][name] = [got, sent]
        t["net_rx"] += rx
        t["net_tx"] += tx
        if live_rx or live_tx:
            hour = time.strftime("%Y-%m-%d %H:00")
            seen = t["net_hours"].get(hour, [0, 0])
            t["net_hours"][hour] = [seen[0] + live_rx, seen[1] + live_tx]
        if prev is None:
            return
        dt = cur["boot"] - prev["boot"]
        if 0 < dt <= MAX_GAP and dt - (cur["mono"] - prev["mono"]) <= 2:
            down, up = live_rx / dt, live_tx / dt
            self.now.update(net_down_bps=down, net_up_bps=up)
            stamp = round(time.time())
            if not t["net_series"] or stamp - t["net_series"][-1][0] >= SERIES_STEP:
                t["net_series"] = (t["net_series"] + [[stamp, round(down), round(up)]])[-SERIES_LEN:]

    def usage(self, prev, cur):
        """CPU, busiest GPU and RAM in percent, kept for the graph."""
        if prev is None or "cpu" not in cur:
            return
        ticks = cur["cpu"][1] - prev["cpu"][1]
        if ticks <= 0:
            return
        ram = self.now["ram"]
        row = [round(time.time()), round(100 * (cur["cpu"][0] - prev["cpu"][0]) / ticks, 1),
               round(max((g["percent"] or 0 for g in self.now["gpus"]), default=0), 1),
               round(100 * ram["used"] / ram["total"], 1) if ram and ram["total"] else 0]
        series = self.t["usage_series"]
        if not series or row[0] - series[-1][0] >= SERIES_STEP:
            self.t["usage_series"] = (series + [row])[-SERIES_LEN:]

    def apps(self, prev, cur, busy, joules, dt):
        """Estimate: split the CPU energy between programs by their CPU time."""
        package = sum(j for k, j in joules.items() if k.startswith("package"))
        if busy <= 0 or not package:
            return
        used = {}
        for key, (name, ticks) in cur["procs"].items():
            d = ticks - prev["procs"].get(key, (name, ticks))[1]
            if d > 0:
                used[name] = used.get(name, 0) + d
        scale = max(busy, sum(used.values()))
        for name, d in used.items():
            j = package * d / scale
            self.t["apps_wh"][name] = self.t["apps_wh"].get(name, 0) + j / 3600
            self.now["apps_w"][name] = j / dt
        totals = self.t["apps_wh"]
        if len(totals) > MAX_APPS:  # fold the smallest into one row
            small = sorted((n for n in totals if n != "other"), key=totals.get)[:len(totals) - MAX_APPS * 3 // 4]
            rest = sum(totals.pop(n) for n in small)
            totals["other"] = totals.get("other", 0) + rest

    def live(self):
        return {"time": time.time(), "uptime": self.m.uptime(), "interval": INTERVAL,
                "efficiency": CHARGER_EFFICIENCY, "now": coarse(self.now, 1),
                "hardware": self.m.hardware(), "totals": coarse(self.t, 2)}


def coarse(value, digits):
    """Round before publishing. Only root may read the CPU energy counters, because exact
    readings can leak what other programs compute; every user can read our files."""
    if isinstance(value, float):
        return round(value, digits)
    if isinstance(value, dict):
        return {k: coarse(v, digits) for k, v in value.items()}
    if isinstance(value, list):
        return [coarse(v, digits) for v in value]
    return value


def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def load_totals(path, boot_id, uptime):
    """Continue this boot's totals after a service restart."""
    try:
        with open(path, encoding="utf-8") as f:
            saved = json.load(f)
        if saved.get("boot_id") == boot_id:
            return {**new_totals(boot_id, uptime), **saved}
    except (OSError, ValueError):
        pass
    return new_totals(boot_id, uptime)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--state-dir", default="/var/lib/wattnet")
    ap.add_argument("--run-dir", default="/run/wattnet")
    args = ap.parse_args()
    for d in (args.state_dir, args.run_dir):
        os.makedirs(d, exist_ok=True)
        os.chmod(d, 0o755)

    machine = Machine()
    boot_id = machine.boot_id()
    saved = os.path.join(args.state_dir, f"boot-{boot_id}.json")
    logger = Logger(machine, load_totals(saved, boot_id, machine.uptime()))
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    last_save = 0.0
    try:
        while True:
            try:
                logger.step(logger.snapshot())
                write_json(os.path.join(args.run_dir, "live.json"), logger.live())
                if time.monotonic() - last_save >= SAVE_EVERY:
                    write_json(saved, coarse(logger.t, 2))
                    last_save = time.monotonic()
            except Exception:  # odd hardware or a vanished file must not stop the service
                traceback.print_exc()
                time.sleep(10)
            time.sleep(INTERVAL)
    finally:
        write_json(saved, coarse(logger.t, 2))


if __name__ == "__main__":
    main()
