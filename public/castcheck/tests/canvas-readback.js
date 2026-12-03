// canvas-readback.js — a castcheck test file.
//
// Measures whether a 2D canvas can be drawn to and read back with
// getImageData. Some locked-down device engines block readback. Reports a
// short hash of the pixels so you can compare engines without shipping an
// image.
(function () {
  var name = 'test:canvas-readback';
  try {
    var c = document.createElement('canvas');
    c.width = 32; c.height = 16;
    var ctx = c.getContext('2d');
    if (!ctx) {
      report(name, { ok: false, error: 'no 2d context' });
      return;
    }
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, 32, 16);
    ctx.fillStyle = '#0b1020';
    ctx.font = '12px sans-serif';
    ctx.fillText('cc', 2, 12);
    var data = ctx.getImageData(0, 0, 32, 16).data;
    var hash = 2166136261;
    for (var i = 0; i < data.length; i++) {
      hash ^= data[i];
      hash = (hash * 16777619) >>> 0;
    }
    report(name, { ok: true, readback: true, pixels: data.length / 4,
      hash: hash.toString(16) });
  } catch (e) {
    report(name, { ok: false, readback: false, error: String(e) });
  }
})();
