// castcheck probe: find the JSON.stringify memory ceiling on this unit.
// Reports each size as it completes; whichever is the LAST one reported is the
// ceiling (the next size is where the renderer dies). Fire-and-forget reports,
// so everything fired before the stall still lands.
(function () {
  'use strict';

  var sizes = [
    [0x100,     '256B'],
    [0x4000,    '16KB'],
    [0x10000,   '64KB'],
    [0x40000,   '256KB'],
    [0x100000,  '1MB'],
    [0x400000,  '4MB'],
    [0x800000,  '8MB']
  ];

  report('probe:begin', { sizes: sizes.map(function (s) { return s[1]; }) });

  for (var i = 0; i < sizes.length; i++) {
    (function (size, name) {
      var t0 = Date.now();
      try {
        var s = '"'.repeat(size);
        var out = JSON.stringify([s, s, s]);
        report('probe:size', {
          ok: true, size: name, len: size,
          outlen: out ? out.length : -1, ms: Date.now() - t0
        });
      } catch (e) {
        report('probe:size', {
          ok: false, size: name, len: size,
          err: String(e), ms: Date.now() - t0
        });
      }
    })(sizes[i][0], sizes[i][1]);
  }

  report('probe:end', { reached: 'all sizes completed' });
})();
