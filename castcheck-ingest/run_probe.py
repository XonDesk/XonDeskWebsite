#!/usr/bin/env python3
"""Run the castcheck suite on the Max and watch the ladder-probe step timings."""
import json
import sys
import time

import requests
import pychromecast as pycc

NS = "urn:x-cast:castcheck.control"
APP = "759D689A"
INGEST = "http://localhost:8080"


def events():
    try:
        return requests.get(f"{INGEST}/events?last=400", timeout=10).json()
    except Exception:
        return []


def cur_status(cc):
    try:
        s = getattr(cc, "status", None)
    except Exception:
        return None
    if callable(s):
        try:
            s = s()
        except Exception:
            return None
    if s is not None and getattr(s, "app_id", None) == APP and getattr(s, "transport_id", None):
        return s
    return None


def main():
    res = pycc.get_chromecasts(timeout=6)
    devices, browser = res if isinstance(res, tuple) else (res, None)
    cc = next((d for d in devices if d.name == "Living Room speaker"
               and "Max" in (getattr(d, "model_name", "") or "")), None)
    if cc is None:
        print("MAX NOT DISCOVERED")
        return 1
    print(f"target {cc.name!r}", flush=True)

    pre = {e["eventId"] for e in events()}
    cc.start()
    time.sleep(3)
    st = cur_status(cc)
    if not st:
        cc.start_app(APP)
        deadline = time.time() + 25
        while time.time() < deadline:
            time.sleep(2)
            st = cur_status(cc)
            if st:
                break
    if not st:
        print("FATAL: app not active")
        return 1
    tid = st.transport_id
    print(f"transport_id={tid}", flush=True)
    time.sleep(4)

    # handshake: confirm the probe test is in the live list
    pre_hs = {e["eventId"] for e in events()}
    cc.socket_client.send_message(tid, NS, {"type": "status", "args": []})
    hs = None
    deadline = time.time() + 15
    while time.time() < deadline and hs is None:
        time.sleep(2)
        for e in events():
            if e["eventId"] not in pre_hs and e["name"] == "status":
                hs = e
                break
    if hs is None:
        print("FATAL: handshake failed")
        return 1
    tests = (hs.get("payload") or {}).get("tests")
    print(f"handshake OK — tests={tests}", flush=True)
    if not tests or "ladder-probe.js" not in str(tests):
        print("WARNING: ladder-probe.js not in the live test list!")

    # run the suite
    pre_run = {e["eventId"] for e in events()}
    print("DISPATCHING runSuite...", flush=True)
    cc.socket_client.send_message(tid, NS, {"type": "runSuite", "args": []})

    new = []
    seen = set()
    deadline = time.time() + 90
    while time.time() < deadline:
        time.sleep(2)
        for e in events():
            if e["eventId"] in pre_run or e["eventId"] in seen:
                continue
            nm = e["name"]
            if nm.startswith("probe:") or nm in ("suite:start", "done", "baseline",
                                                 "test:timeout", "test:error", "error"):
                seen.add(e["eventId"])
                new.append(e)
        names = {e["name"] for e in new}
        if "probe:stringify" in names or "done" in names:
            print(f"[*] terminal event seen ({len(new)} events) — final sweep...", flush=True)
            time.sleep(4)
            for e in events():
                if e["eventId"] in pre_run or e["eventId"] in seen:
                    continue
                nm = e["name"]
                if nm.startswith("probe:") or nm in ("suite:start", "done", "baseline",
                                                     "test:timeout", "test:error", "error"):
                    seen.add(e["eventId"])
                    new.append(e)
            break

    print("=" * 70, flush=True)
    print(f"SUITE EVENTS ({len(new)})", flush=True)
    print("=" * 70, flush=True)
    for e in new:
        pt = json.dumps(e.get("payload", {}))
        print(f"  {e['name']:16s} {pt[:250]}", flush=True)

    try:
        cc.disconnect()
    except Exception:
        pass
    if browser:
        try:
            browser.stop_discovery()
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
