#!/usr/bin/env python3
"""Uplink health check: 5x status BEFORE fire (all must reply), then fire,
poll 15s, then probe. Tells us if the report path was healthy pre-fire."""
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


def wait_status_reply(pre_ids, timeout):
    deadline = time.time() + timeout
    while time.time() < deadline:
        for e in events():
            if e["eventId"] not in pre_ids and e["name"] == "status":
                return e
        time.sleep(1)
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
    time.sleep(4)  # let receiver arm

    # ---- UPLINK HEALTH: 5 status round-trips before fire ----
    ok = 0
    for i in range(5):
        pre_ids = {e["eventId"] for e in events()}
        t0 = time.time()
        cc.socket_client.send_message(tid, NS, {"type": "status", "args": []})
        ev = wait_status_reply(pre_ids, 8)
        dt = time.time() - t0
        if ev:
            ok += 1
            bf = (ev.get("payload") or {}).get("beacon")
            print(f"  uplink[{i}] OK in {dt:.1f}s  beacon={json.dumps(bf) if bf is not None else '-'}", flush=True)
        else:
            print(f"  uplink[{i}] LOST after {dt:.1f}s", flush=True)
        time.sleep(1)
    print(f"UPLINK RESULT: {ok}/5 replies", flush=True)

    # ---- FIRE ----
    pre_fire = {e["eventId"] for e in events()}
    print("FIRING...", flush=True)
    cc.socket_client.send_message(tid, NS, {"type": "fire", "args": []})
    time.sleep(15)
    new = []
    for e in events():
        if e["eventId"] not in pre_fire and (e["name"].startswith("beacon:") or e["name"] == "fire"):
            new.append(e)
    print(f"after 15s: {[e['name'] for e in new]}", flush=True)

    # ---- PROBE ----
    print("PROBING status (liveness)...", flush=True)
    pre_probe = {e["eventId"] for e in events()}
    cc.socket_client.send_message(tid, NS, {"type": "status", "args": []})
    probe = wait_status_reply(pre_probe, 15)
    if probe:
        p = probe.get("payload") or {}
        print(f"PROBE REPLY -> JS ALIVE. beacon={json.dumps(p.get('beacon'))} running={p.get('running')}", flush=True)
    else:
        print("NO PROBE REPLY -> JS thread stuck/crashed", flush=True)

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
