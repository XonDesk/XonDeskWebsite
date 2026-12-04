// probe-big.js — the OOM-risky half of the limits probe. Runs LAST in the
// suite: if the renderer dies here, every earlier test's report is already
// in ingest.
//   1. repeat(536870887): a 537MB one-byte string. The serialization ceiling
//      measured earlier was ~480MB — if this report is missing, the
//      allocation killed the renderer (=> string/heap ceiling < 537MB).
//   2. WebAssembly.Memory growth: how far can live wasm memory grow before
//      the renderer dies? (headroom for the beacon ladder.)
(function () {
  function rep(k, v) { try { report('test:big:' + k, v); } catch (e) {} }

  // ---- 1. the 537MB one-byte string --------------------------------------
  try {
    var s = 'a'.repeat(536870887);
    rep('repeat537', { status: 'OK', len: s.length });
    s = null;
  } catch (e) {
    rep('repeat537', { status: 'threw', error: String(e).slice(0, 80) });
  }

  // ---- 2. wasm memory growth ceiling --------------------------------------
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