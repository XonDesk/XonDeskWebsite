# castcheck

castcheck is a feature-detection harness for headless web runtimes reached
through Google Cast. It runs small test scripts on browsers you cannot attach
devtools to — smart speakers, TVs and set-top boxes that expose themselves only
as Cast targets — and sends the results back over the network to a runner
machine. Think Modernizr or a compatibility test suite, except the page runs on
the device and remote control is the whole premise. You have no hands on the
device.

## How it maps onto the XonDesk website

castcheck ships as two parts of this repository:

- **The harness** is static. It lives in `public/castcheck/` and the Astro build
  copies it verbatim into the site. It serves at `https://xondesk.com/castcheck/`.
- **The ingest service** is `castcheck-ingest/`. It is the source of
  `api.xondesk.com`. GitHub Pages cannot run it, so it deploys separately. The
  same server also serves the harness under `/castcheck/`, so you can self-host
  the whole tool on a LAN machine for devices that cannot reach the public site.

```
public/castcheck/
  runner/index.html      desktop page: discover a target, launch, dispatch, watch
  receiver/index.html    harness host that runs on the device
  tests/*.js             test files, injected as <script> before the baseline
  config.json            appId, namespace, endpoint, test list, tone url
  media/tone440.wav      440 Hz tone, played through loadMedia
  media/silence.wav      looped to keep the Cast session alive
castcheck-ingest/
  server/index.js        ingest + static server (api.xondesk.com)
  demo/simulate-receiver.js   headless receiver, for the local demo and CI
  tools/make-media.js    regenerates the two WAV assets
```

## The runner (`public/castcheck/runner/`)

A desktop page. It loads the Cast sender SDK, reads `config.json` for the
`appId`, and lets you connect to a target and launch the receiver app. From
there you dispatch control messages, play the 440 Hz tone through `loadMedia`
(audio output is one of the capabilities under test), and watch reported events
arrive as the suite runs.

## The receiver (`public/castcheck/receiver/`)

The harness host on the device. Boot order:

1. It arms the control-message listener first, on namespace
   `urn:x-cast:castcheck.control`, before anything else runs.
2. It starts a silent, looping `<audio>` element. Cast evicts an idle session,
   which would kill a suite mid-run.
3. It starts the Cast receiver context.

The runner sends `{"type":"<command>","args":[...]}`. Each command dispatches to
a named entry on `window.exports`: `runSuite`, `cancel`, `status`, `fire`,
`setEndpoint`. `setEndpoint` overrides the reports endpoint at runtime. An app
launched by `appId` loads the fixed receiver URL and cannot use `?ep=`, so this
command gives the runner the same override over the control channel. The URL
must be `https` to avoid mixed-content blocking.

### Suite lifecycle

`runSuite` injects each test file from the list as a `<script>` tag, with a 4
second load timeout per file. It skips a file that times out, then runs the
baseline check, then reports `done`. The test list comes from, in order: the
`?tests=a.js,b.js` URL parameter, then `localStorage`, then `config.json`. A new
test means you relaunch the receiver with new parameters. You do not re-register
the Cast receiver app.

### Baseline inventory

The Modernizr part. The baseline reports the user agent, an `isTypeSupported`
codec matrix you define, a storage estimate, and the presence of WebAssembly,
SharedWorker, Proxy, IntersectionObserver and BroadcastChannel. It also runs
`eval` and `new Function('return 1')()` explicitly, because whether the engine
permits dynamic code is itself one of the capabilities castcheck measures.

### No CSP, by design

The receiver has no Content-Security-Policy meta tag. castcheck measures what
the device engine allows, including dynamic code. A CSP would block that and
falsify our own test. The receiver runs only inside a Cast receiver app you
register and control.

### No console

There is no devtools on these targets, so console output is unrecoverable.
Everything observable leaves through `report()`.

## Reporting

Every result goes through `report(name, payload)`, which POSTs
`{eventId, name, payload, t}` to `config.endpoint`
(default `https://api.xondesk.com/ingest`) with `fetch` `keepalive: true` and a 4
second `AbortController`. Devices get killed mid-suite constantly, so partial
results must still land. Each report carries a random `eventId`; the server
dedupes on it, because devices relaunch and re-report. A `?ep=` override lets the
receiver send to a runner you self-host on the LAN.

## The ingest service (`castcheck-ingest/server/index.js`)

Plain node, zero build steps, no dependencies.

- `POST /ingest` — accept a report, dedupe on `eventId`, append to
  `events.jsonl`. `OPTIONS /ingest` answers the CORS preflight.
- `GET /events?last=N` — the most recent N events as JSON.
- Everything else is served statically under `/castcheck/`.

Run it:

```
cd castcheck-ingest
npm start              # http://localhost:8080
```

## Demo

With the server running:

```
cd castcheck-ingest
npm run demo
```

The demo simulates a receiver because CI has no Cast device. It runs the real
`tests/dynamic-newfunction.js` through `new Function`, dispatches
`{"type":"fire"}` to `window.exports.fire`, shows the server dedupe a repeated
`eventId`, and reads the events back.

## License

MIT. See `LICENSE`.
