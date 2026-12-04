# castcheck — Google Home Max handoff (v2)

**Purpose:** state of the world after the TheHole boundary investigation, and the
mission for the next session: **find a new entry point** — a leak primitive that
actually works within this renderer's memory ceiling.

**Last updated:** 2026‑12‑04, after pinning the stringify/OOM boundary on the device.
**Local notes only — do not commit or push.** Some values below (tunnel URLs) are
ephemeral.

---

## 0. TL;DR

- The receiver, harness, and control channel all work. The only thing that fails is
  the payload itself: **TheHole (CVE‑2021‑38003) never fires on this Max**, because
  its trigger point (~537 MB of serialized output) sits just above the renderer's
  memory ceiling (~463–482 MB of output). The renderer OOMs ~55–75 MB short of the hole.
- This is a **verified device limit, not a code bug**. Evidence in §3, mechanism in §4.
- **Next mission:** find a different entry point that leaks memory info from this
  Chrome 90 / CrKey 1.56 renderer without needing to push allocations past ~480 MB.
  Requirements and seeds in §1.

---

## 1. MISSION — find a new entry point

### The question

> CVE‑2021‑38003 (TheHole) is out of reach on this device by a small margin.
> What *other* primitive can we extract from this renderer that works inside its
> ~480 MB memory ceiling?

### Hard requirements for any candidate

1. **Must run inside the Max's renderer limits.** Anything whose answer requires
   allocating more than ~480 MB of live V8 heap is out (that is exactly why TheHole
   died here). Prefer primitives whose cost is constant or small (a few MB at most).
2. **Must be answerable through the existing channel.** The only output path is
   `report(name, payload)` → POST → ingest. No console, no CSP relief. Answers must
   be serializable JSON strings.
3. **Must be a real, citable fact about this build** (Chrome 90.0.4430.225 /
   CrKey 1.56.500000 / V8 9.x on aarch64) — not a generic browser fact. Every claim
   needs either device evidence or a source citation to the exact V8 era.
4. **Must survive a fresh app boot.** Single-shot; the renderer may die at any time.
   Report early, report often, keepalive audio running (already in place).

### Candidate directions to research (seeds — verify each before believing it)

- **Other V8 leaks from the same era (Chrome 89–91, V8 9.x).** Look for
  CVE‑2021‑xxxxx V8 issues with small, allocation-light triggers: e.g.
  `Array.prototype.sort` comparator abuse, `Proxy`/`Symbol.toPrimitive` re-entrancy,
  `Intl`/ICU surfaces, `RegExp` backtracking, `Map`/`Set` iteration. For each: what
  does it leak, how much memory does it need, is it reachable from Cast receiver JS?
- **Allocation-boundary fingerprinting (generalize what we just did).** We pinned
  the renderer's OOM boundary by binary-searching `JSON.stringify` output size. The
  *same technique* can characterize other limits: max live heap, max array length
  before OOM, GC behavior under pressure. Even if none of these is a
  "vulnerability," they are legitimate answers to "what can we learn from this
  renderer?" and they constrain any future exploit.
- **Non-memory leaks.** `performance.now()` resolution, `Date` precision,
  `navigator` properties, canvas fingerprinting, audio context — all answerable
  within the ceiling. Lower signal, but they work and compose with a later
  memory-based question.
- **A different V8 bug entirely.** E.g. a use-after-free in a Blink/V8 component
  that is reachable from receiver JS and whose trigger is allocation-light.
  Search the Chromium issue tracker for "leak" + "V8" + "90" or "CrKey."

### How to evaluate a candidate (the test rig)

1. **Implement** in `public/castcheck/receiver/index.html` (or a new test file
   injected via `runSuite`). Must be self-contained, report its own result, and
   never block the keepalive loop.
2. **Deploy:** commit → push to `main` → GitHub Pages builds (`astro build`) →
   ~6–7 min. Verify the served bytes at `xondesk.com/castcheck/...` before firing.
3. **Fire:** `cd castcheck-ingest && python fire_beacon.py` (full ladder) or
   `CASTCHECK_SIZE=0x... python fire_beacon.py` (single-size mode — one size per
   fresh boot, removes allocation-history confound).
4. **Read the capture:** `castcheck-ingest/captures/ladder-*.json`. Look for the
   stage's report event; check `diagnostics.app_alive_at_end` and
   `liveness_after_fire`.
5. **Acceptance:** the stage reports `ok:true` with a real payload, the renderer
   is still alive after, and the answer is reproducible across ≥2 fresh boots.

### What NOT to do

- Do not invent a "full ladder" the device did not report. If a stage dies, say so.
- Do not assume a candidate works because it works on desktop Chrome. This renderer
  has a ~480 MB ceiling; anything heavier than that is out of scope by definition.
- Do not hardcode secrets. Credentials go in args/env, never in the repo.

---

## 2. Device & environment (unchanged — verified this session)

| Item | Value |
|---|---|
| Device | Google Home Max ("Living Room speaker"), audio‑only Cast device |
| IP : port | `192.168.8.203:8009` |
| Transport | **TLSv1.3** (raw plaintext socket probes fail — use a TLS‑aware client) |
| SSDP UDN / uuid | `a0c01917-7f97-02f8-c4ad-ac917718186d` (must be supplied; a `None` uuid broke pychromecast status) |
| Receiver UA | `Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.225 Safari/537.36 CrKey/1.56.500000 DeviceType/SmartSpeaker` |
| Engine | Chromium **90.0.4430.225** / V8 9.x on aarch64 |
| cast_build_revision | `1.56.275994` |
| Eureka | `/setup/eureka_info` (NOT `/eureka_info`). `setup_state=60` = healthy, `51` = wedged |
| Registered test serial | `8206M99TA5` |
| Rig IP (this host) | `192.168.8.175` |

The receiver UA confirms the exact engine: **Chromium 90 / CrKey 1.56.5** — this is
the unpatched CVE‑2021‑38003 build the question targets.

---

## 3. Evidence — the boundary is pinned (this session's fires)

All fires used **single-size mode** (`CASTCHECK_SIZE` env + `size` field in the
`fire` payload): one size per fresh app boot, so allocation history is not a
confound. NEST=8, SPARSE_IDX=20000 fixed throughout.

| STR_LEN | Serialized output | Result | Capture |
|---|---|---|---|
| `0x310000` (3.05 MB) | **463.2 MB** | ✅ survives — full report sequence | `ladder-20261203-225524.json` (×2 confirmed) |
| `0x330000` (3.17 MB) | 482.1 MB | 💀 renderer dies | `ladder-20261203-225142.json` |
| `0x330800` (3.18 MB) | 482.4 MB | 💀 dies (survived once earlier — noisy) | `ladder-20261203-225004.json` |
| `0x330C00` (3.19 MB) | 482.5 MB | 💀 dies | `ladder-20261203-224827.json` |
| `0x331000` (3.19 MB) | 482.7 MB | 💀 dies | earlier in session |
| `0x390000` (3.52 MB) | **537.1 MB** | 💀 dies | `ladder-20261203-225846.json` |

**Reading:** the renderer's ceiling is a **noisy band at ~463–482 MB** of
serialized output. Which side you land on depends on the app's baseline memory at
boot (audio loop, Cast stack, cgroup headroom). The hole's threshold is
**~537 MB** (§4). Gap: **~55–75 MB.** The Max never reaches the hole.

### Output-size model (exact)

```
s = '"' * L                      # serializes to 2L+2 chars (each " -> \")
a[SPARSE_IDX=20000] = s          # sparse slot — required for the hole path
a[0..NEST-1] = s                 # NEST=8 filled slots
b[i] = a  for i < NEST           # 8 nested copies
total(L) ≈ 8 * (9*(2L+2) + 19992*4 + 20000) + overhead
       ≈ 144*L + ~0.7 MB
hole fires when total(L) > String::kMaxLength = 536,870,888
  => L >= ~0x38CDDB (~3.52 MB string -> ~537 MB output)
```

Verified against device data: `0x310000` → 463.2 MB (survives), `0x390000` →
537.1 MB (dies, just past the threshold). The model matches.

---

## 4. TheHole mechanism (source-grounded, V8 9.x era)

Confirmed against the actual V8 source for this build's era (commit
`a4252db3`, Chrome 95 writeup — identical to Chrome 90's `src/json/`):

1. **Serialization.** `JSON.stringify` writes into an `IncrementalStringBuilder`
   (`src/strings/string-builder-inl.h`): parts are V8-heap seq strings
   (32 B → … → 16 KB cap, `kMaxPartLength`), accumulated into a **cons-string
   chain** (`accumulator_`). No large C++ buffer — the output lives on the V8 heap.

2. **Overflow check** (`Accumulate()`):
   ```cpp
   if (accumulator()->length() + new_part->length() > String::kMaxLength) {
     new_accumulator = factory()->empty_string();
     overflowed_ = true;          // ← flag set, NO exception thrown
   }
   ```
   `String::kMaxLength` on 64-bit without pointer compression:
   `(1 << 29) - 24 = 536,870,888` chars (~537 MB). *(Assumption: CrKey does not
   enable pointer compression. If it did, kMaxLength = (1<<28)-16 ≈ 268 MB — but
   the observed ceiling is above that, so the no-compression value is consistent.)*

3. **The leak path** (`SerializeArrayLikeSlow`, `src/json/json-stringifier.cc`):
   ```cpp
   if (result == UNCHANGED) {            // sparse slot hit
     if (builder_.HasOverflowed()) return EXCEPTION;   // ← no pending_exception set
     builder_.AppendCString("null");
   }
   ```
   This is **why the receiver's structure matters**: the sparse slot at
   `a[20000]` forces the `HasOverflowed()` check *mid-array*, after the running
   total has crossed kMaxLength. Without a sparse slot, overflow would surface at
   `Finish()` with a proper `RangeError` — no hole.

4. **The catch.** The builtin's exception path reads the isolate's exception
   slot. Since no exception was ever set, the slot still holds its default value:
   **`TheHole`**. The `catch (hole)` clause receives TheHole itself — a V8-internal
   sentinel leaked to script. That is the entire CVE.

### Why it dies on this Max

At the moment the overflow check fires, the V8 heap holds ~537 MB of live 1-byte
seq-string parts (the accumulator chain) + the source strings + the arrays. The
Max's renderer has a ceiling of ~480 MB of live output before it OOMs. So the
renderer dies ~55–75 MB short of the trigger. On a desktop with a multi-GB heap,
the hole fires comfortably; here, the trigger and the OOM nearly coincide.

**This is a genuine, source-grounded result — not a receiver bug.** The receiver
code is correct; the device's heap is just too small to reach the hole.

---

## 5. Harness & channels (unchanged, verified working)

```
 Controller (fire_beacon.py)                Home Max (192.168.8.203:8009, TLSv1.3)
   get_chromecasts() -> 'Living Room speaker'   launches app 759D689A (castcheck)
   cc.start_app("759D689A")                    loads xondesk.com/castcheck/receiver/
   send_message(TRANSPORT_ID,                        | runs beacon JS
     "urn:x-cast:castcheck.control",                 | report() POST (fetch, keepalive)
     {"type":"status"|"fire"|...})                   v
        ^                              https://<tunnel>.trycloudflare.com/ingest
        |  custom-namespace reply               (cloudflared quick tunnel)
        +--------------------------------+-----------------+
                                          v
                                   localhost:8080  (castcheck-ingest server)
                                          |  dedupes on eventId, writes events.jsonl
                                          v
                                   GET /events?last=N   <-- fire_beacon.py polls this
```

**Channel A — control (in).** Cast custom namespace `urn:x-cast:castcheck.control`.
Messages are addressed to the **launched app's `transportId`** (never `receiver-0`).
The receiver arms a `addCustomMessageListener` on that namespace and dispatches to
`window.exports.{runSuite,cancel,status,fire,setEndpoint}`.

**Channel B — report (out).** Receiver JS calls `report(name, payload)` →
`POST /ingest` to the tunnel → `:8080`. The harness reads results by polling
`GET /events`. This is how every stage of the ladder lands in `events.jsonl`.

### The key gotcha (the #1 "device isn't responding" cause)

Custom‑namespace Cast messages must be addressed to the **launched app's
`transportId`**, not `receiver-0`. Sending to `receiver-0` → silently dropped.
`transportId` is read from the active `CastStatus` after launch (the one whose
`app_id == "759D689A"`).

### pychromecast 14.x API notes (don't re-learn these)

- `get_chromecasts(timeout=N)` returns `(devices, browser)` where `devices` are
  **ready‑to‑use `Chromecast` objects**. Do NOT construct `Chromecast(host, port)`
  manually (the constructor changed and throws).
- Pick the target by `name`/`model_name`, use the returned object directly.
- Read live app state via `cc.status` (an object with `app_id`, `transport_id`).
  - `new_cast_status` is a *setter* (calling it bare throws) — don't treat it as a getter.
- A disconnect closes the app → next run must re‑launch (`start_app`) and re‑poll until
  `cc.status.app_id == "759D689A"` before sending to its transportId.
- Clean up with `browser.stop_discovery()` and `cc.disconnect()`.

### Harness modes

- **Full ladder:** `python fire_beacon.py` — runs the whole stage ladder.
- **Single-size:** `CASTCHECK_SIZE=0x... python fire_beacon.py` — fires one size,
  one fresh boot, no allocation-history confound. Use for boundary work.
- **Diag block:** every capture carries `diagnostics` — `uplink_ok/total`,
  `liveness_after_fire`, `app_alive_at_end`, auto-attributed `reason`.

### Ingest server

- `cd castcheck-ingest && node server/index.js` → `:8080`.
- Routes reports from the tunnel; dedupes on eventId; writes `events.jsonl`.
- Read results: `curl -s "http://localhost:8080/events?last=20"`.

### Tunnel

- Quick tunnels are ephemeral (no uptime guarantee). Bootstrap a fresh one each
  session: `cloudflared.exe tunnel --url http://localhost:8080`.
- Point reports there via `config.json` or runtime `setEndpoint(httpsUrl)`.
- **Durable target (not yet built):** `api.xondesk.com` running `server/index.js`
  over HTTPS. Verify with `curl -s https://api.xondesk.com/ingest` before relying
  on it — do NOT assume it exists.

---

## 6. Deploy pipeline (unchanged)

1. Edit `public/castcheck/receiver/index.html` (or a new test file).
2. `git add -A && git commit -m "..." && git push origin main`.
3. GitHub Actions runs `astro build` → deploys to `xondesk.com/castcheck/`.
   **~6–7 minutes.** Poll `curl -s https://xondesk.com/castcheck/receiver/index.html`
   and verify the served bytes contain your change before firing.
4. Fire via the harness. Read the capture.

**Working dir:** `D:/code/XonDeskWebsite/castcheck-ingest/`. Site root:
`D:/code/XonDeskWebsite/` (Astro + `public/castcheck/`).

---

## 7. Current live state (as of this handoff)

- **Live receiver:** ladder version with `SIZE_LADDER = [0x310000, 0x314000,
  0x318000, 0x31C000]`, `CFG = {STR_LEN: 0x280000, NEST: 8, SPARSE_IDX: 20000,
  GROOM: 0x2400}`. Single-size mode active (harness sends `size` field).
- **Ingest server `:8080`:** UP; routing reports from the tunnel.
- **Tunnel:** ephemeral; bootstrap fresh each session.
- **Latest captures:** see §3 table. All in `castcheck-ingest/captures/`.
- **Harness:** `fire_beacon.py` hardened (uplink check, app-death detection,
  single-size mode, diagnostics block).
- **Working dir:** `D:/code/XonDeskWebsite/castcheck-ingest/`. Site root:
  `D:/code/XonDeskWebsite/` (Astro + `public/castcheck/`).

---

## 8. Command cheat‑sheet

```bash
# Ingest server (:8080)
cd D:/code/XonDeskWebsite/castcheck-ingest
node server/index.js

# Read device replies
curl -s "http://localhost:8080/events?last=20"

# Tunnel
cloudflared.exe tunnel --url http://localhost:8080

# Live config
curl -s https://xondesk.com/castcheck/config.json

# Full ladder
python fire_beacon.py

# Single-size (boundary work)
CASTCHECK_SIZE=0x310000 python fire_beacon.py
```

Control send (pychromecast 14.x):
```python
import pychromecast as pycc, time
devices, browser = pycc.get_chromecasts(timeout=6)
cc = next(d for d in devices if d.name == "Living Room speaker")
cc.start(); time.sleep(3)
if getattr(cc, "status", None) is None or cc.status.app_id != "759D689A":
    cc.start_app("759D689A"); time.sleep(10)   # poll until active
tid = cc.status.transport_id                    # <-- the key fix
cc.socket_client.send_message(tid, "urn:x-cast:castcheck.control",
                              {"type": "fire", "size": 0x310000})
```

---

## 9. Open / unverified (be honest about these next session)

- **The new entry point.** This is the open mission. See §1 for requirements,
  seeds, and the test rig.
- **Pointer compression assumption.** If CrKey enables V8 pointer compression,
  `String::kMaxLength` = (1<<28)-16 ≈ 268 MB, not 537 MB. The observed ceiling
  (~480 MB) is above 268 MB, so the no-compression value is consistent — but this
  is not independently verified. If you find a way to read V8 flags on the device
  (e.g. via a different JS surface), confirm.
- **The exact OOM boundary.** It is a noisy band (~463–482 MB), not a fixed size.
  Per-boot baseline memory determines which side you land on. Do not treat any
  single fire as a definitive boundary without ≥2 repetitions.
- **Whether other Home Max units (or a newer CrKey) report past the boundary.**
  Untested on a second unit. The boundary may be unit/build-specific.
- **Tunnel durability** — accepted risk, handled by design: every session bootstraps
  a fresh quick tunnel (§5). The durable `api.xondesk.com` path is the long‑term fix
  but is NOT assumed to exist yet — verify before relying on it.
