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
  // The 537MB allocation probe lives in probe-big.js (runs last, OOM-risky).
  var rp = {};
  var probes = [
    ['n268435439', 268435439],  // below compressed max -> expect OK if compressed
    ['n268435447', 268435447],  // above compressed max -> RangeError if compressed
    ['n536870889', 536870889]   // above uncompressed max -> RangeError either way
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
})();