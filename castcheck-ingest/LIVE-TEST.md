# castcheck live test — status and runbook (local notes)

These are working notes for the live Home Max test. They are local only. Do not
commit or push this file. Some values here (the tunnel URL) are temporary.

Last updated during the session on 2026-12-03.

## What is deployed and working

- **Website harness is live.** The static harness ships with the Astro site and
  serves from GitHub Pages:
  - Runner: `https://xondesk.com/castcheck/runner/`
  - Receiver: `https://xondesk.com/castcheck/receiver/`
  - Config: `https://xondesk.com/castcheck/config.json`
  - Tests, media (`tone440.wav`, `silence.wav`), and the monitor page also serve
    under `/castcheck/`.
- **Cast receiver app is registered.**
  - Name: `castcheck`
  - Application ID: `759D689A`
  - Type: Custom Receiver → `https://xondesk.com/castcheck/receiver/`
  - "Google Cast for Audio" is enabled, so it runs on an audio-only device.
  - Status: Unpublished. It launches on authorized devices.
  - Registered test device: Home Max L, serial `8206M99TA5`.
- **The runner connects to the Home Max.** The Cast session establishes, and the
  control buttons enable.
- **The receiver runs on the device.** `loadMedia` for the 440 Hz tone resolves
  on the target, which confirms the receiver app is alive and handling media.
- **Local ingest server works.** `castcheck-ingest/server/index.js` accepts
  reports, dedupes on `eventId`, writes JSONL, and serves `/events`. The local
  demo and direct `curl` tests pass: `new Function` returns 42, `{"type":"fire"}`
  calls `window.exports.fire`, a repeated `eventId` dedupes, and the ingest to
  events round-trip returns the records.
- **The reports tunnel works from the LAN.** `loca.lt` is blocked by the router,
  so a cloudflared quick tunnel is used instead. `GET` and `POST` through the
  tunnel reach the local server, and the router resolves the tunnel host, so the
  device can reach it too.
- **The monitor page works.** It shows the USB camera and a live microphone
  level and peak-frequency meter, so a screenshot can confirm the tone.

## Still open (in progress)

- **Device reports have not landed in the server yet.** The receiver defaulted
  to `https://api.xondesk.com/ingest`, which does not exist in DNS, so boot
  reports failed. The runtime `setEndpoint` command did not produce a report
  either. To isolate the cause, the receiver's boot endpoint is now pointed at
  the tunnel through `config.json`. On its next launch the receiver sends
  `receiver:ready` straight to the server. If that lands, the device report path
  works and the earlier gap was the control message; if it does not, the device
  cannot reach the tunnel.
- **Visual confirmation of the tone is pending.** The tone was 1 second, too
  short to catch on the monitor. It is now 20 seconds.

## The pieces and how they connect

```
 Runner (Chrome tab)                 Home Max (audio Cast device)
 xondesk.com/castcheck/runner/  --->  launches app 759D689A
   | Cast control channel              loads xondesk.com/castcheck/receiver/
   | urn:x-cast:castcheck.control        | runs test files, baseline
   | loadMedia(tone440.wav)              | report() POST
   v                                     v
 Device picker (native Chrome UI)    https://<tunnel>.trycloudflare.com/ingest
                                         |  (cloudflared)
                                         v
                                      localhost:8080  (castcheck-ingest server)
                                         |  GET /events
 Monitor (Chrome tab) <--- USB webcam + microphone watch the speaker
 localhost:8080/castcheck/monitor/
```

## Current temporary values

- Tunnel URL (ephemeral, dies when cloudflared stops):
  `https://storm-hash-circumstances-packs.trycloudflare.com`
- `config.json` `endpoint` is temporarily the tunnel. Revert it after the test.

## How to run the test

1. Start the ingest server:
   ```
   cd castcheck-ingest
   node server/index.js        # serves :8080, writes events.jsonl
   ```
2. Start the tunnel (cloudflared binary in the scratchpad during this session):
   ```
   cloudflared.exe tunnel --url http://localhost:8080
   # copy the https://<name>.trycloudflare.com URL it prints
   ```
3. Confirm the tunnel reaches the server:
   ```
   curl -s -o /dev/null -w '%{http_code}\n' https://<name>.trycloudflare.com/castcheck/config.json
   ```
4. Open the monitor in Chrome and allow camera + microphone:
   `http://localhost:8080/castcheck/monitor/`
   It auto-selects the USB camera (Logitech HD Webcam C525, `046d:0826`).
5. Open the runner in Chrome: `https://xondesk.com/castcheck/runner/`
6. Click the Cast button and select Home Max L in the native device picker.
   (This picker is browser chrome, so it needs a human click.)
7. Verify the device reports: watch `GET /events` fill as the receiver boots and
   when you click Run suite.
   ```
   curl -s http://localhost:8080/events?last=20
   ```
8. Click "Play 440 Hz tone (loadMedia)". Screenshot the monitor. The peak
   frequency should read about 440 Hz and the tone banner should turn green.

## Control commands (sent over the Cast channel)

`window.exports` on the receiver: `runSuite`, `cancel`, `status`, `fire`,
`setEndpoint`. `setEndpoint(httpsUrl)` overrides the reports endpoint at runtime,
because an app launched by `appId` loads the fixed receiver URL and cannot use
`?ep=`.

## Cleanup after the test

1. Revert the endpoint in `public/castcheck/config.json` back to
   `https://api.xondesk.com/ingest`.
2. Decide on the tone length. 20 seconds suits a live test; a shorter tone suits
   production. Set it in `castcheck-ingest/tools/make-media.js` and regenerate.
3. Commit and push the revert so the live site matches the production design.
4. Stop the tunnel and the local server when done.
5. For a permanent data path, stand up `api.xondesk.com` running
   `server/index.js` with HTTPS, instead of the tunnel.
