"""python3 -m unittest test_powerd   (no root needed)"""
import os
import tempfile
import unittest

import powerd


def snap(sec, energy, ac=True, batteries=(), mono=None, busy=0, procs=None):
    return {"boot": sec, "mono": sec if mono is None else mono, "ac": ac,
            "rapl": {k: (v, 1000e6) for k, v in energy.items()},
            "batteries": list(batteries), "cpu": (busy, sec * 100), "procs": procs or {}}


def battery(status, watts, now_wh=50.0):
    return {"name": "BAT0", "status": status, "watts": watts, "now_wh": now_wh}


class PowerTest(unittest.TestCase):
    def logger(self):
        return powerd.Logger(None, powerd.new_totals("b", 100))

    def test_counter_wrap(self):
        self.assertEqual(powerd.counter_delta(10, 990, 1000), 20)

    def test_energy_added_across_wrap(self):
        lg = self.logger()
        lg.step(snap(0, {"psys": 900e6}))
        lg.step(snap(5, {"psys": 150e6}))  # 250 J in 5 s
        self.assertAlmostEqual(lg.now["total_w"], 50)
        self.assertAlmostEqual(lg.t["total_wh"], 250 / 3600)
        self.assertAlmostEqual(lg.t["wall_wh"], 250 / 3600 / powerd.CHARGER_EFFICIENCY)

    def test_battery_sensor_wins_when_discharging(self):
        lg = self.logger()
        b = [battery("Discharging", 20.0)]
        lg.step(snap(0, {"psys": 0}, False, b))
        lg.step(snap(5, {"psys": 250e6}, False, b))
        self.assertEqual(lg.now["total_w"], 20)
        self.assertEqual(lg.now["wall_w"], 0)
        self.assertEqual(lg.t["battery_s"], 5)

    def test_sleep_is_not_counted_as_awake_energy(self):
        lg = self.logger()
        lg.step(snap(0, {"psys": 0}, False, [battery("Discharging", 5, 50)]))
        lg.step(snap(3600, {"psys": 500e6}, False, [battery("Discharging", 5, 48)], mono=2))
        self.assertEqual(lg.t["total_wh"], 0)
        self.assertEqual(lg.t["sleep_s"], 3598)
        self.assertEqual(lg.t["sleep_battery_wh"], 2)

    def test_long_gap_ignored(self):
        lg = self.logger()
        lg.step(snap(0, {"psys": 0}))
        lg.step(snap(300, {"psys": 500e6}))
        self.assertEqual((lg.t["total_wh"], lg.t["gap_s"]), (0, 300))

    def test_app_share(self):
        lg = self.logger()
        lg.step(snap(0, {"package": 0}, busy=0, procs={("1", "1"): ("a", 0)}))
        lg.step(snap(5, {"package": 100e6}, busy=100, procs={("1", "1"): ("a", 25)}))
        self.assertAlmostEqual(lg.t["apps_wh"]["a"], 25 / 3600)

    def test_published_values_are_coarse(self):
        self.assertEqual(powerd.coarse({"a": [1.23456, 7, "x", None]}, 1), {"a": [1.2, 7, "x", None]})

    def test_program_list_is_limited(self):
        lg = self.logger()
        old = {(str(i), "1"): (f"p{i}", 0) for i in range(500)}
        new = {key: (name, 1) for key, (name, _) in old.items()}
        lg.step(snap(0, {"package": 0}, procs=old))
        lg.step(snap(5, {"package": 500e6}, busy=500, procs=new))
        self.assertLessEqual(len(lg.t["apps_wh"]), powerd.MAX_APPS)
        self.assertAlmostEqual(sum(lg.t["apps_wh"].values()), 500 / 3600)

    def test_memory_and_intel_graphics(self):
        with tempfile.TemporaryDirectory() as root:
            files = {"proc/meminfo": "MemTotal: 1000 kB\nMemAvailable: 400 kB\n",
                     "sys/class/drm/card1/device/vendor": "0x8086\n",
                     "sys/class/drm/card1/gt/gt0/rc6_residency_ms": "5000\n"}
            for name, text in files.items():
                os.makedirs(os.path.dirname(os.path.join(root, name)), exist_ok=True)
                with open(os.path.join(root, name), "w") as f:
                    f.write(text)
            m = powerd.Machine(root)
            self.assertEqual(m.memory()["used"], 600 * 1024)
            first = {"mono": 0, "gpus": m.gpus()}
            later = {"mono": 2, "gpus": [{**first["gpus"][0], "idle_ms": 6500}]}
            self.assertEqual(powerd.gpu_usage(first, later)[0]["percent"], 25)

    def test_empty_machine(self):
        with tempfile.TemporaryDirectory() as root:
            m = powerd.Machine(root)
            self.assertEqual((m.memory(), m.gpus(), m.rapl(), m.network()), (None, [], {}, {}))
            m.hardware()
            m.power_supply()

    def test_traffic(self):
        lg = self.logger()
        first = dict(snap(0, {}), net={"wlan0": (1000, 100)})
        lg.step(first)  # everything since boot counts, but not as speed
        self.assertEqual((lg.t["net_rx"], lg.t["net_tx"], lg.t["net_hours"]), (1000, 100, {}))
        lg.step(dict(snap(5, {}), net={"wlan0": (6000, 600)}))
        self.assertEqual((lg.now["net_down_bps"], lg.now["net_up_bps"]), (1000, 100))
        lg.step(dict(snap(10, {}), net={"wlan0": (200, 50)}))  # counter reset
        self.assertEqual((lg.t["net_rx"], lg.t["net_tx"]), (6200, 650))

    def test_traffic_not_counted_twice_after_restart(self):
        lg = self.logger()
        lg.step(dict(snap(0, {}), net={"wlan0": (1000, 100)}))
        again = powerd.Logger(None, lg.t)
        again.step(dict(snap(60, {}), net={"wlan0": (1500, 100)}))
        self.assertEqual(again.t["net_rx"], 1500)

    def test_network_skips_virtual_interfaces(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, "proc/net"))
            with open(os.path.join(root, "proc/net/dev"), "w") as f:
                f.write("head\nhead\n" + "".join(
                    f"  {n}: 10 1 0 0 0 0 0 0 20 1 0 0 0 0 0 0\n"
                    for n in ("lo", "docker0", "veth1", "br-1", "tun0", "wlp0s20f3")))
            self.assertEqual(powerd.Machine(root).network(), {"wlp0s20f3": (10, 20)})


if __name__ == "__main__":
    unittest.main()
