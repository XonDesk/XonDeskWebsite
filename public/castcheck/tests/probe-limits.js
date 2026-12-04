// probe-limits.js — non-memory + boundary facts about this renderer.
//
// Answers the open questions from castcheck-ingest/HANDOFF.md §9 directly
// from the device:
//   1. String::kMaxLength via the repeat() threshold => pointer compression
//      on/off (V8 9.0 BUILD.gn defaults compression ON for arm64, but the
//      Chromium build may override; the device settles it).
//   2. Timer resolution, Date precision, AudioContext rate, navigator facts.
//   3. WebAssembly.Memory growth ceiling (live-heap headroom probe).
//
// Each group reports under its own name so a renderer death mid-probe still
// leaves the earlier results in ingest.
(function () {
  function rep(k, v) { try { report('test:limits:' + k, v); } catch (e) {} }

  // ---- 1. repeat threshold / pointer compression --------------------------
  // V8 throws RangeError when length > String::kMaxLength.
  //   no compression: kMaxLength = (1<<29)-24 = 536870888
  //   compressed:     kMaxLength = (1<<28)-16 = 268435440 (if V8 9.0 lowers it)
  // A 537MB one-byte string also tests the heap ceiling: if the renderer OOMs
  // instead of reporting, the allocation died (that step's report is missing).
  var rp = {};
  var probes = [
    ['n268435439', 268435439],  // below compressed max -> expect OK if compressed
    ['n268435447', 268435447],  // above compressed max -> RangeError if compressed
    ['n536870887', 536870887],  // below uncompressed max -> allocates 537MB (OOM?)
    ['n536870889', 536870889]   // above uncompressed max -> RangeError if not compressed
  ];
  for (var i = 0; i < probes.length; i++) {
    try {
      var s = 'a'.repeat(probes[i][1]);
      rp[probes[i][0]] = 'OK len=' + s.length;
      s = null;
    } catch (e) {
      rp[probes[i][0]] = String(e).slice(0, 60);
    }
  }
  rep('repeat', rp);

  // ---- 2. timing / audio / navigator --------------------------------------
  var t = {};
  try {
    var prev = performance.now(), min = Infinity;
    for (var j = 0; j < 300; j++) {
      var now = performance.now();
      if (now > prev) { var d = now - prev; if (d < min) min = d; }
      prev = now;
    }
    t.perfnow_min_delta_ms = min;
    var str = String(performance.now());
    t.perfnow_subms_digits = str.indexOf('.') >= 0 ? str.split('.')[1].length : 0;
  } catch (e) { t.perfnow_error = String(e); }
  try {
    var d = new Date();
    t.date_ms = d.getMilliseconds();
    t.date_iso_tail = d.toISOString().slice(14, 23);
  } catch (e) { t.date_error = String(e); }
  try {
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) { t.audio = 'none'; }
    else {
      var ac = new C();
      t.audio = { sampleRate: ac.sampleRate, state: ac.state,
                  baseLatency: ac.baseLatency, outputLatency: ac.outputLatency };
    }
  } catch (e) { t.audio_error = String(e); }
  try {
    t.navigator = {
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigator.deviceMemory,
      maxTouchPoints: navigator.maxTouchPoints,
      platform: navigator.platform,
      uaData: !!navigator.userAgentData,
      gc: typeof gc
    };
  } catch (e) { t.navigator_error = String(e); }
  rep('facts', t);

  // ---- 3. wasm memory growth ceiling (last: may kill the renderer) --------
  try {
    var mem = new WebAssembly.Memory({ initial: 1, maximum: 65536 });
    var pages = 1;
    for (var k = 0; k < 40; k++) {           // grow by 64MB chunks
      var before = mem.buffer.byteLength;
      try { mem.grow(1024); } catch (e) { break; }
      if (mem.buffer.byteLength === before) break;
      pages += 1024;
    }
    rep('wasm_mem', { pages: pages, bytes: pages * 65536 });
  } catch (e) { rep('wasm_mem', { error: String(e) }); }
})();