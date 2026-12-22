"""Writes made-up data for the README screenshot: python3 docs/demo.py OUT_DIR"""
import json
import math
import os
import sys
import time

out = sys.argv[1]
os.makedirs(os.path.join(out, "state"), exist_ok=True)
now = time.time()
stamps = [round(now - 3600 + i * 5) for i in range(720)]
series = [[t, round(18 + 6 * math.sin(i / 23) + 2 * math.sin(i / 3), 2), round(7 + 4 * math.sin(i / 23), 2)]
          for i, t in enumerate(stamps)]
net = [[t, round(abs(900_000 * math.sin(i / 17) + 200_000 * math.sin(i / 2))), round(abs(90_000 * math.sin(i / 11)))]
       for i, t in enumerate(stamps)]
hour = lambda back: time.strftime("%Y-%m-%d %H:00", time.localtime(now - back * 3600))
totals = {
    "boot_id": "demo", "boot_time": now - 21600, "tracking_since": now - 21570, "untracked_start_s": 30,
    "tracked_s": 21500, "sleep_s": 0, "gap_s": 4, "sleep_battery_wh": 0, "total_wh": 112.4, "wall_wh": 127.7,
    "domain_wh": {"package": 46.2, "dram": 6.1, "psys": 112.4}, "ac_s": 16000, "ac_wh": 84.0, "battery_s": 5500,
    "battery_wh": 28.4, "charged_wh": 12.3, "min_w": 6.8, "max_w": 41.2, "max_at": now - 4000,
    "hours": {hour(i): 14 + 8 * abs(math.sin(i)) for i in range(6)},
    "apps_wh": {"firefox": 14.2, "code": 9.8, "gnome-shell": 4.1, "python3": 2.2, "spotify": 1.4},
    "series": series, "net_rx": 3_420_000_000, "net_tx": 410_000_000, "net_last": {},
    "net_hours": {hour(i): [int(5e8 * abs(math.sin(i + 1))), int(6e7 * abs(math.cos(i)))] for i in range(6)},
    "net_series": net,
    "usage_series": [[t, round(16 + 12 * abs(math.sin(i / 19)) + 5 * abs(math.sin(i / 3)), 1),
                      round(30 * abs(math.sin(i / 41)), 1), round(55 + 6 * math.sin(i / 90), 1)]
                     for i, t in enumerate(stamps)],
}
live = {
    "time": now + 5, "uptime": 21600, "interval": 1, "efficiency": 0.88, "totals": totals,
    "now": {"ac": True, "ram": {"used": 9.4e9, "total": 16.4e9, "swap_used": 1.1e9, "swap_total": 8.6e9},
            "gpus": [{"name": "Intel graphics", "percent": 18, "mem_used": None, "mem_total": None},
                     {"name": "NVIDIA GeForce RTX", "percent": 34, "mem_used": 1.2e9, "mem_total": 6.4e9}], "total_w": 19.4, "wall_w": 24.1, "source": "platform sensor (psys)", "cpu_percent": 14.0,
            "domain_w": {"package": 7.9}, "apps_w": {"firefox": 2.4, "code": 1.1}, "net_interfaces": ["wlan0"],
            "batteries": [{"name": "BAT0", "status": "Charging", "percent": 76, "watts": 14.2, "volts": 12.4,
                           "now_wh": 41.0, "full_wh": 54.0, "design_wh": 60.0, "cycles": 112, "charge_limit": 80}]},
    "hardware": {"temps": {"coretemp Package id 0": 52}, "fans": {"laptop fan1": 2300}, "freq_avg_mhz": 1850,
                 "freq_max_mhz": 3900, "brightness": 60, "profile": "balanced", "governor": "powersave",
                 "limit_long_w": 28, "limit_short_w": 64, "throttles": 0, "load": ["0.92", "1.04", "0.88"]},
}
with open(os.path.join(out, "live.json"), "w") as f:
    json.dump(live, f)
for i, (wh, hours) in enumerate(((188.0, 9), (96.5, 5), (240.3, 11)), 1):
    with open(os.path.join(out, "state", f"boot-demo{i}.json"), "w") as f:
        json.dump({"boot_id": f"demo{i}", "boot_time": now - i * 86400, "tracked_s": hours * 3600,
                   "total_wh": wh, "net_rx": i * 1_300_000_000, "net_tx": i * 150_000_000}, f)
