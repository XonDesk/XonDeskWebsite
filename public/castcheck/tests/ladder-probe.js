// castcheck probe: time each sub-step of the beacon's stage1 (trigger) work
// on-device, so we can localize where the Max stalls.
(function () {
  'use strict';

  // Step 1: the 8 MB string.
  var t0 = Date.now();
  var s;
  try {
    s = '"'.repeat(0x800000);
  } catch (e) {
    report('probe:repeat', { ok: false, err: String(e), ms: Date.now() - t0 });
    return;
  }
  report('probe:repeat', { ok: true, len: s.length, ms: Date.now() - t0 });

  // Step 2: build the sparse/nested arrays exactly like trigger() does.
  var t1 = Date.now();
  var a = [];
  a[20000] = s;
  for (var i = 0; i < 10; i++) a[i] = s;
  var b = [];
  for (var i2 = 0; i2 < 10; i2++) b[i2] = a;
  report('probe:arrays', { ok: true, ms: Date.now() - t1 });

  // Step 3a: smaller serialization (~24 MB) — does ANY stringify survive?
  var t2 = Date.now();
  try {
    var small = JSON.stringify([s, s, s]);
    report('probe:stringify-small', { ok: true, outlen: small ? small.length : -1, ms: Date.now() - t2 });
  } catch (e) {
    report('probe:stringify-small', { ok: false, err: String(e), ms: Date.now() - t2 });
  }

  // Step 3b: the ~92 MB serialization (the exact shape of stage1/trigger).
  var t3 = Date.now();
  try {
    var out = JSON.stringify(b);
    report('probe:stringify', { ok: true, outlen: out ? out.length : -1, ms: Date.now() - t3 });
  } catch (e) {
    report('probe:stringify', { ok: false, err: String(e), ms: Date.now() - t3 });
  }
})();
