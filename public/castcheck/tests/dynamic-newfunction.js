// dynamic-newfunction.js — a castcheck test file.
//
// Test files are plain scripts. The receiver injects them as <script> tags
// before the baseline suite runs. They observe the engine and send results
// through report(name, payload). There is no console on these targets.
//
// This test measures whether the engine permits dynamic code through
// new Function, and reports the computed result.
(function () {
  var name = 'test:dynamic-newfunction';
  try {
    var fn = new Function('a', 'b', 'return a + b;');
    var value = fn(19, 23);
    report(name, { ok: value === 42, value: value, method: 'new Function' });
  } catch (e) {
    report(name, { ok: false, error: String(e), method: 'new Function' });
  }
})();
