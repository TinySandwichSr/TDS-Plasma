/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
/* TDS plasma shape library: simple parametric parts, sizes in inches.
 * make(kind, params) -> { paths: [[points_mm, closed]], units: 4, notes: [], kind: 'shape' }
 */
(function (root) {
  'use strict';
  const IN = 25.4, TAU = Math.PI * 2;

  const SHAPES = {
    gear: { label: 'Gear', fields: [['od', 'Outside diameter', 4], ['teeth', 'Teeth', 16, 1], ['hole', 'Center hole', 1]] },
    square: { label: 'Square', fields: [['size', 'Side', 4], ['r', 'Corner radius', 0], ['hole', 'Center hole', 0]] },
    rectangle: { label: 'Rectangle', fields: [['w', 'Width', 6], ['h', 'Height', 3], ['r', 'Corner radius', 0.25], ['hole', 'Center hole', 0]] },
    circle: { label: 'Circle', fields: [['d', 'Diameter', 4], ['hole', 'Center hole', 0]] },
    star: { label: 'Star', fields: [['d', 'Point-to-point diameter', 5], ['points', 'Points', 5, 1], ['inner', 'Inner size (%)', 45, 1], ['hole', 'Center hole', 0]] },
  };

  const close = p => (p.push(p[0].slice()), p);
  function circle(r, cx = 0, cy = 0) {
    const n = Math.max(48, Math.ceil(TAU * r / 0.5)), p = [];
    for (let i = 0; i < n; i++) p.push([cx + r * Math.cos(TAU * i / n), cy + r * Math.sin(TAU * i / n)]);
    return close(p);
  }
  function roundRect(w, h, r) {
    r = Math.max(0, Math.min(r, w / 2 - 1e-6, h / 2 - 1e-6));
    if (r <= 0) return close([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]);
    const p = [], seg = Math.max(8, Math.ceil(Math.PI / 2 * r / 0.5));
    const corners = [[w / 2 - r, -h / 2 + r, -Math.PI / 2], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI]];
    for (const [cx, cy, a0] of corners) for (let i = 0; i <= seg; i++) { const a = a0 + Math.PI / 2 * i / seg; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return close(p);
  }
  // Spur gear with involute flanks (20 deg pressure angle), sized by outside diameter.
  function gear(od, z) {
    z = Math.max(6, Math.round(z));
    const m = od / (z + 2), rp = m * z / 2, ra = rp + m, rf = Math.max(rp - 1.25 * m, m * 0.5);
    const rb = rp * Math.cos(20 * Math.PI / 180);
    const inv = a => Math.tan(a) - a;
    const half = Math.PI / (2 * z) + inv(Math.acos(rb / rp));       // half tooth angle at the base circle
    const flank = [], N = 8, r0 = Math.max(rb, rf);
    for (let i = 0; i <= N; i++) {
      const r = r0 + (ra - r0) * i / N, a = Math.acos(Math.min(1, rb / r));
      flank.push([r, Math.max(0.002, half - inv(a))]);                                // (radius, angle offset from tooth center)
    }
    const p = [], step = TAU / z;
    for (let k = 0; k < z; k++) {
      const c = k * step;
      const pt = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
      p.push(pt(rf, c - step / 2 + 0.0001));                         // root, between teeth
      p.push(pt(rf, c - flank[0][1]));
      for (const [r, off] of flank) p.push(pt(r, c - off));          // rising flank
      const tipA = flank[N][1], tn = 4;
      for (let i = 1; i < tn; i++) p.push(pt(ra, c - tipA + 2 * tipA * i / tn));   // tip land
      for (let i = N; i >= 0; i--) p.push(pt(flank[i][0], c + flank[i][1]));       // falling flank
      p.push(pt(rf, c + flank[0][1]));
      p.push(pt(rf, c + step / 2 - 0.0001));
    }
    return close(p);
  }
  function star(d, n, innerPct) {
    n = Math.max(3, Math.round(n));
    const ro = d / 2, ri = ro * Math.max(5, Math.min(95, innerPct)) / 100, p = [];
    for (let i = 0; i < 2 * n; i++) { const a = Math.PI / 2 + Math.PI * i / n, r = i % 2 ? ri : ro; p.push([r * Math.cos(a), r * Math.sin(a)]); }
    return close(p);
  }

  function make(kind, prm) {
    const S = SHAPES[kind]; if (!S) throw new Error('Unknown shape');
    const v = {}; for (const [k, , d] of S.fields) { const x = parseFloat(prm && prm[k]); v[k] = isFinite(x) ? x : d; }
    const notes = [], mm = x => x * IN;
    let outer, size;
    switch (kind) {
      case 'gear': outer = gear(mm(v.od), v.teeth); size = v.od; break;
      case 'square': outer = roundRect(mm(v.size), mm(v.size), mm(v.r)); size = v.size; break;
      case 'rectangle': outer = roundRect(mm(v.w), mm(v.h), mm(v.r)); size = Math.min(v.w, v.h); break;
      case 'circle': outer = circle(mm(v.d) / 2); size = v.d; break;
      case 'star': outer = star(mm(v.d), v.points, v.inner); size = v.d * v.inner / 100; break;
    }
    if (!(size > 0)) throw new Error('Sizes must be bigger than zero.');
    const paths = [[outer, true]];
    if (v.hole > 0) {
      if (v.hole >= size * 0.95) notes.push('The center hole is as big as the part, so it was left out.');
      else paths.push([circle(mm(v.hole) / 2), true]);
    }
    return { paths, units: 4, notes, kind: 'shape', shape: kind, values: v };
  }

  const api = { SHAPES, make };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TDSShapes = api;
})(typeof self !== 'undefined' ? self : this);
