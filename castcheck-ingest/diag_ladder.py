#!/usr/bin/env python3
"""Diagnostic: fire the beacon, then probe status MID-RUN to tell whether the
device's JS thread is alive (reports lost in transit) or stuck/crashed.

Sequence: launch -> handshake(status) -> fire -> poll 10s -> PROBE status
-> keep polling events up to 90s total. Report everything.
"""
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
    print(f"baseline events excluded: {len(pre)}", flush=True)

    cc.start()
    time.sleep(3)

    # launch (fresh boot)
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

    # handshake first (proves control channel + fuller build before we fire)
    time.sleep(4)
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
    bf = (hs.get("payload") or {}).get("beacon")
    print(f"HANDSHAKE OK  beacon={json.dumps(bf)}", flush=True)
    if not isinstance(bf, dict):
        print("WARNING: no beacon field — minimal build?")
    if bf and bf.get("stageWVerified"):
        print("NOTE: stageW already verified from a prior run — firing again will say 'already fired' or re-arm")

    # FIRE
    pre_fire = {e["eventId"] for e in events()}
    print("FIRING...", flush=True)
    cc.socket_client.send_message(tid, NS, {"type": "fire", "args": []})

    def sweep(tag):
        got = []
        for e in events():
            if e["eventId"] in pre_fire or any(e["eventId"] == g["eventId"] for g in got):
                continue
            if e["name"].startswith("beacon:") or e["name"] == "fire":
                got.append(e)
        if got:
            print(f"  [{tag}] new: " + " | ".join(g["name"] for g in got), flush=True)
        return got

    # Phase 1: short poll (ladder should be quick)
    time.sleep(10)
    n1 = sweep("phase1/10s")
    names1 = {e["name"] for e in n1}
    print(f"phase1: {sorted(names1)}", flush=True)

    # Phase 2: PROBE — is the JS thread still responsive?
    print("PROBING status (liveness check)...", flush=True)
    pre_probe = {e["eventId"] for e in events()}
    try:
        cc.socket_client.send_message(tid, NS, {"type": "status", "args": []})
    except Exception as ex:
        print(f"  probe send failed: {ex}", flush=True)
    probe_reply = None
    deadline = time.time() + 15
    while time.time() < deadline and probe_reply is None:
        time.sleep(2)
        for e in events():
            if e["eventId"] not in pre_probe and e["name"] == "status":
                probe_reply = e
                break
    if probe_reply:
        p = probe_reply.get("payload") or {}
        print(f"  PROBE REPLY LANDED -> JS THREAD ALIVE. beacon={json.dumps(p.get('beacon'))} running={p.get('running')}", flush=True)
    else:
        print("  NO PROBE REPLY in 15s -> JS thread stuck/crashed mid-ladder", flush=True)

    # Phase 3: keep polling the rest of the window
    n2 = []
    deadline = time.time() + 60
    while time.time() < deadline:
        time.sleep(3)
        before = len(n1) + len(n2)
        n2.extend(sweep("phase3"))
        if len(n1) + len(n2) > before:
            names = {e["name"] for e in n1 + n2}
            if "beacon:stageW" in names and "fire" in names:
                print("full ladder seen — stopping early", flush=True)
                break

    all_new = n1 + [e for e in n2 if e not in n1]
    print("=" * 70, flush=True)
    print(f"TOTAL NEW EVENTS: {len(all_new)}", flush=True)
    for e in all_new:
        pt = json.dumps(e.get("payload", {}))
        print(f"  {e['name']:18s} {pt[:220]}", flush=True)
    names = {e["name"] for e in all_new}
    print("full ladder:", ("beacon:stageW" in names) and ("fire" in names), flush=True)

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
