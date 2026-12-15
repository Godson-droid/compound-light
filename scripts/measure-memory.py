#!/usr/bin/env python3
"""Report PSS/RSS of the live stack (fnn nodes + Node server) from /proc.
Usage: python3 scripts/measure-memory.py [label]"""
import os, sys
label = sys.argv[1] if len(sys.argv) > 1 else "stack"
rows, total_pss, total_rss = [], 0, 0
for pid in sorted((p for p in os.listdir("/proc") if p.isdigit()), key=int):
    try:
        cmd = open(f"/proc/{pid}/cmdline", "rb").read().replace(b"\0", b" ").decode(errors="ignore")
        if "fnn/fnn" not in cmd and "server/server.mjs" not in cmd: continue
        if "measure-memory" in cmd: continue
        roll = {}
        for line in open(f"/proc/{pid}/smaps_rollup"):
            k, _, v = line.partition(":")
            if k in ("Rss", "Pss"): roll[k] = int(v.split()[0])
    except Exception:
        continue
    rows.append((int(pid), cmd.strip()[:70], roll.get("Pss", 0), roll.get("Rss", 0)))
    total_pss += roll.get("Pss", 0); total_rss += roll.get("Rss", 0)
for pid, cmd, pss, rss in rows:
    print(f"{pid:>7}  PSS {pss/1024:7.1f} MiB  RSS {rss/1024:7.1f} MiB  {cmd}")
print(f"{label}: {len(rows)} processes, total PSS {total_pss/1024:.1f} MiB, "
      f"total RSS {total_rss/1024:.1f} MiB (Render free limit 512 MiB)")
