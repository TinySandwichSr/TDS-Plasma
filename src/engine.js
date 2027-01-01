/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
/* TDS plasma engine: DXF -> plasma G-code for the TDS Fab table (OpenBuilds GRBL / BlackBox,
 * torch height probe). JavaScript port of the tds-plasma-gcode skill's dxf2plasma.py
 * (its built-in DXF reader and miter offset). Runs in a browser or in Node, no dependencies.
 *
 * Added for the app: opts.scale and opts.rotate (degrees CCW), applied to the part before
 * kerf, lead-ins and layout. With scale 1 and rotate 0 the output matches the Python script.
 */
(function (root) {
  'use strict';
  const PI = Math.PI;

  // feed mm/min, pierce delay s, pierce height mm, cut height mm, confirmed on Mike's table?
  const MATERIALS = {
    '16ga':  { F: 2000, pierce: 1.8, ph: 2.5, ch: 1.2, ok: true,  label: '16 ga steel', note: "16 ga steel/galv (from Mike's Fusion posts)" },
    '14ga':  { F: 1900, pierce: 1.8, ph: 2.5, ch: 1.2, ok: false, label: '14 ga steel', note: '14 ga steel' },
    '1/8al': { F: 2000, pierce: 1.8, ph: 2.5, ch: 1.2, ok: true,  label: '1/8 aluminum', note: '1/8 aluminum (ANDELI 60 ALU 1/8 preset)' },
    '1/8':   { F: 1600, pierce: 1.8, ph: 3.0, ch: 1.2, ok: false, label: '1/8 steel', note: '1/8 steel' },
    '3/16':  { F: 1300, pierce: 1.8, ph: 3.5, ch: 1.5, ok: false, label: '3/16 steel', note: '3/16 steel' },
    '1/4':   { F: 900,  pierce: 2.0, ph: 3.8, ch: 1.5, ok: false, label: '1/4 steel', note: '1/4 steel' },
  };
  const TABLE_MM = 60 * 25.4;

  // Langmuir CrossFire (FireControl) with a PrimeWeld CUT60. Same material keys, but its own numbers, in inches:
  // feed in/min, pierce delay s, pierce height, cut height, amps. Speeds and amps for 16 ga, 3/16 and 1/4 are
  // PrimeWeld's published CUT60 chart; 14 ga, 12 ga and the 1/8s are read between chart rows. Pierce delays and heights are
  // typical values from the Langmuir forum; FireControl's own fault message says never go under 0.5 s. NONE of it is confirmed on the actual table yet, so ok is false throughout.
  const lmMat = (ipm, pierce, amps, label) => ({ F: ipm * 25.4, ipm, pierce, ph: 0.15 * 25.4, ch: 0.06 * 25.4, amps, ok: false, label, note: label });
  const LM_MATERIALS = {
    '16ga':  lmMat(110, 0.5, 30, '16 ga steel'),
    '14ga':  lmMat(98, 0.5, 33, '14 ga steel'),
    '12ga':  lmMat(91, 0.6, 36, '12 ga steel'),
    '1/8al': lmMat(100, 0.7, 40, '1/8 aluminum'),
    '1/8':   lmMat(88, 0.7, 39, '1/8 steel'),
    '3/16':  lmMat(63, 0.8, 45, '3/16 steel'),
    '1/4':   lmMat(47, 1.0, 45, '1/4 steel'),
  };
  const TABLES = {
    tds: { label: 'TDS table', materials: MATERIALS, kerf: 1.1, margin: 1.0, w: TABLE_MM, h: TABLE_MM },
    langmuir: { label: 'Langmuir', materials: LM_MATERIALS, kerf: 0.055 * 25.4, margin: 6.35, w: 48 * 25.4, h: 24 * 25.4 },
  };

  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Python str(float): 2.0 -> "2.0", 1.8 -> "1.8"
  const pyf = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  // Python "%.Nf" (round half to even on exact ties)
  function fx(v, n) {
    let s = v.toFixed(n);
    const scaled = Math.abs(v) * Math.pow(10, n);
    const fl = Math.floor(scaled);
    if (scaled - fl === 0.5 && fl % 2 === 0) {           // exact tie, toFixed rounded up
      const t = (fl / Math.pow(10, n)) * Math.sign(v);
      s = t.toFixed(n);
    }
    if (/^-0\.?0*$/.test(s)) s = s.slice(1);
    return s;
  }

  // ---------------------------------------------------------------- DXF reading
  function pairs(text) {
    const lines = text.split(/\r\n|\r|\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();   // like Python splitlines()
    const out = [];
    for (let i = 0; i + 1 < lines.length; i += 2) out.push([lines[i].trim(), lines[i + 1].trim()]);
    return out;
  }

  function arcPts(cx, cy, r, a0, a1, tol) {
    while (a1 <= a0) a1 += 2 * PI;
    const sweep = a1 - a0;
    let n = 2;
    if (r > tol) {
      const c = Math.max(-1, Math.min(1, 1 - tol / Math.max(r, 1e-9)));
      n = Math.max(2, Math.ceil(sweep / (2 * Math.acos(c))) + 1);
    }
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = a0 + sweep * k / (n - 1);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  function bulgePts(p, q, b, tol) {
    if (Math.abs(b) < 1e-9) return [p, q];
    const th = 4 * Math.atan(b), c = dist(p, q), r = Math.abs(c / (2 * Math.sin(th / 2)));
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    const d = Math.sqrt(Math.max(r * r - (c / 2) ** 2, 0));
    const ux = (q[0] - p[0]) / c, uy = (q[1] - p[1]) / c;
    const s = ((b > 0) === (Math.abs(th) < PI)) ? 1 : -1;
    const cx = mx - uy * d * s, cy = my + ux * d * s;
    const a0 = Math.atan2(p[1] - cy, p[0] - cx), a1 = Math.atan2(q[1] - cy, q[0] - cx);
    let pts = b > 0 ? arcPts(cx, cy, r, a0, a1, tol) : arcPts(cx, cy, r, a1, a0, tol).reverse();
    pts[0] = p; pts[pts.length - 1] = q;
    return pts;
  }

  // Parse once into entities + blocks + units (the slow part), flatten later at any tolerance.
  function parseDXF(text) {
    const it = pairs(text);
    const ents = [], blocks = {};
    let section = null, units = 0, cur = null, curblk = null, poly = null;
    const target = () => (curblk ? blocks[curblk] : ents);
    for (let i = 0; i < it.length; i++) {
      const [c, v] = it[i];
      if (c === '9' && v === '$INSUNITS' && i + 1 < it.length) units = parseInt(it[i + 1][1], 10) || 0;
      if (c === '2' && i && it[i - 1][0] === '0' && it[i - 1][1] === 'SECTION') section = v;
      if (section !== 'ENTITIES' && section !== 'BLOCKS') continue;
      if (c === '0') {
        if (cur !== null && cur.t !== 'VERTEX' && cur.t !== 'SEQEND' &&
            cur.t !== 'BLOCK' && cur.t !== 'ENDBLK' && cur.t !== 'POLYLINE') target().push(cur);
        if (v === 'BLOCK') { cur = { t: 'BLOCK' }; continue; }
        if (v === 'ENDBLK') { curblk = null; cur = { t: 'ENDBLK' }; continue; }
        if (v === 'VERTEX' && poly !== null) { cur = { t: 'VERTEX' }; poly.v.push(cur); continue; }
        if (v === 'SEQEND') { if (poly !== null) target().push(poly); poly = null; cur = { t: 'SEQEND' }; continue; }
        cur = { t: v, v: [] };
        if (v === 'POLYLINE') poly = cur;
        continue;
      }
      if (cur === null) continue;
      if (cur.t === 'BLOCK' && c === '2') { curblk = v; blocks[v] = []; continue; }
      if (cur.t === 'LWPOLYLINE' && (c === '10' || c === '20' || c === '42')) {
        if (c === '10') cur.v.push({ '10': v });
        else if (cur.v.length) cur.v[cur.v.length - 1][c] = v;
        continue;
      }
      if (cur.t === 'SPLINE' && ['10', '20', '11', '21', '40'].includes(c)) {
        (cur['L' + c] = cur['L' + c] || []).push(parseFloat(v)); continue;
      }
      if (!(c in cur)) cur[c] = v;
    }
    return { ents, blocks, units };
  }

  function tfApply(tf, pts) {
    if (!tf) return pts;
    const [dx, dy, sx, sy, rot] = tf, cr = Math.cos(rot), sr = Math.sin(rot);
    return pts.map(([x, y]) => [dx + (x * sx) * cr - (y * sy) * sr, dy + (x * sx) * sr + (y * sy) * cr]);
  }

  // B-spline evaluation (same result as scipy BSpline for non-rational splines)
  function bsplineEval(kn, cps, deg, x) {
    const nc = cps.length;
    let k = deg;
    while (k < nc - 1 && x >= kn[k + 1]) k++;
    const d = [];
    for (let j = 0; j <= deg; j++) d.push(cps[j + k - deg].slice());
    for (let r = 1; r <= deg; r++) {
      for (let j = deg; j >= r; j--) {
        const den = kn[j + 1 + k - r] - kn[j + k - deg];
        const al = den === 0 ? 0 : (x - kn[j + k - deg]) / den;
        d[j] = [(1 - al) * d[j - 1][0] + al * d[j][0], (1 - al) * d[j - 1][1] + al * d[j][1]];
      }
    }
    return d[deg];
  }

  function flatten(e, tol, blocks, tf, depth) {
    depth = depth || 0;
    const t = e.t, g = (k, dflt = 0) => (e[k] !== undefined ? parseFloat(e[k]) : dflt);
    const ocs = g('230', 1.0) < 0;
    let res = [];
    if (t === 'LINE') {
      res = [[[[g('10'), g('20')], [g('11'), g('21')]], false]];
    } else if (t === 'CIRCLE') {
      const p = arcPts(g('10'), g('20'), g('40'), 0, 2 * PI - 1e-9, tol); p[p.length - 1] = p[0];
      res = [[p, true]];
    } else if (t === 'ARC') {
      res = [[arcPts(g('10'), g('20'), g('40'), g('50') * PI / 180, g('51') * PI / 180, tol), false]];
    } else if (t === 'LWPOLYLINE' || t === 'POLYLINE') {
      const vs = e.v.map(v => [parseFloat(v['10'] || 0), parseFloat(v['20'] || 0), parseFloat(v['42'] || 0)]);
      const closed = Math.trunc(g('70', 0)) & 1;
      if (!vs.length) return [];
      let pts = [vs[0].slice(0, 2)];
      const n = vs.length;
      for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
        const a = vs[i], b = vs[(i + 1) % n];
        pts = pts.concat(bulgePts(a.slice(0, 2), b.slice(0, 2), a[2], tol).slice(1));
      }
      if (closed && dist(pts[0], pts[pts.length - 1]) > 1e-9) pts.push(pts[0]);
      res = [[pts, !!closed || dist(pts[0], pts[pts.length - 1]) < 1e-6]];
    } else if (t === 'ELLIPSE') {
      const cx = g('10'), cy = g('20'), mx = g('11'), my = g('21'), ra = g('40', 1);
      const p0 = g('41', 0); let p1 = g('42', 2 * PI);
      while (p1 <= p0) p1 += 2 * PI;
      const R = Math.hypot(mx, my), ang = Math.atan2(my, mx);
      const n = Math.max(16, Math.trunc((p1 - p0) * R / Math.max(tol * 20, 1e-3)));
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const u = p0 + (p1 - p0) * k / n, x = R * Math.cos(u), y = R * ra * Math.sin(u);
        pts.push([cx + x * Math.cos(ang) - y * Math.sin(ang), cy + x * Math.sin(ang) + y * Math.cos(ang)]);
      }
      const closed = Math.abs((p1 - p0) - 2 * PI) < 1e-6;
      if (closed) pts[pts.length - 1] = pts[0];
      res = [[pts, closed]];
    } else if (t === 'SPLINE') {
      const deg = Math.trunc(g('71', 3)), kn = e.L40 || [];
      const zip = (a, b) => (a || []).map((x, i) => [x, (b || [])[i]]).filter(p => p[1] !== undefined);
      const cps = zip(e.L10, e.L20), fps = zip(e.L11, e.L21);
      let pts = null;
      if (cps.length && kn.length && kn.length === cps.length + deg + 1) {
        let L = 0; for (let i = 0; i < cps.length - 1; i++) L += dist(cps[i], cps[i + 1]);
        const n = Math.max(20, Math.trunc(L / Math.max(tol * 10, 1e-3)));
        const u0 = kn[deg], u1 = kn[kn.length - deg - 1], step = (u1 - u0) / (n - 1);
        pts = [];
        for (let i = 0; i < n; i++) pts.push(bsplineEval(kn, cps, deg, i === n - 1 ? u1 : i * step + u0));
      }
      if (pts === null) pts = fps.length ? fps : cps;
      if (!pts.length) return [];
      const closed = (Math.trunc(g('70', 0)) & 1) || (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1e-6);
      if (closed && dist(pts[0], pts[pts.length - 1]) > 1e-9) pts = pts.concat([pts[0]]);
      res = [[pts, !!closed]];
    } else if (t === 'INSERT' && e['2'] in blocks && depth < 16) {
      const sub = [g('10'), g('20'), g('41', 1), g('42', 1), g('50') * PI / 180];
      for (const be of blocks[e['2']]) res = res.concat(flatten(be, tol, blocks, sub, depth + 1));
    }
    if (ocs) res = res.map(([p, c]) => [p.map(([x, y]) => [-x, y]), c]);
    return res.map(([p, c]) => [tfApply(tf, p), c]);
  }

  function readPaths(parsed, tol) {
    if (parsed.paths) return parsed.paths.map(([p, c]) => [p.map(q => q.slice()), c]);   // SVG / STL importers
    let out = [];
    for (const e of parsed.ents) out = out.concat(flatten(e, tol, parsed.blocks, null));
    return out;
  }

  // ---------------------------------------------------------------- geometry
  function area(p) {
    let s = 0;
    for (let i = 0; i < p.length - 1; i++) s += p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1];
    return 0.5 * s;
  }
  function inside(pt, poly) {
    const [x, y] = pt; let c = false;
    for (let i = 0; i < poly.length - 1; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[i + 1];
      if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) c = !c;
    }
    return c;
  }

  function chain(paths, join, closeGap) {
    const closed = paths.filter(([p, c]) => c && p.length > 3).map(([p]) => p);
    const opens = paths.filter(([p, c]) => !c && p.length > 1).map(([p]) => p.slice());
    const loops = [], left = []; let autoclosed = 0;
    while (opens.length) {
      let cur = opens.shift(), grew = true;
      while (grew && dist(cur[0], cur[cur.length - 1]) > join) {
        grew = false;
        for (let i = 0; i < opens.length; i++) {
          const o = opens[i];
          if (dist(cur[cur.length - 1], o[0]) <= join) { cur = cur.concat(o.slice(1)); opens.splice(i, 1); grew = true; break; }
          if (dist(cur[cur.length - 1], o[o.length - 1]) <= join) { cur = cur.concat(o.slice().reverse().slice(1)); opens.splice(i, 1); grew = true; break; }
          if (dist(cur[0], o[o.length - 1]) <= join) { cur = o.concat(cur.slice(1)); opens.splice(i, 1); grew = true; break; }
          if (dist(cur[0], o[0]) <= join) { cur = o.slice().reverse().concat(cur.slice(1)); opens.splice(i, 1); grew = true; break; }
        }
      }
      const gap = dist(cur[0], cur[cur.length - 1]);
      if (gap <= join && cur.length > 3) { cur[cur.length - 1] = cur[0]; loops.push(cur); }
      else if (cur.length > 3 && gap <= closeGap) { cur.push(cur[0]); loops.push(cur); autoclosed++; }
      else left.push(cur);
    }
    return { loops: closed.concat(loops), opens: left, autoclosed };
  }

  function clean(p, eps = 1e-4) {
    const q = [p[0]];
    for (const pt of p.slice(1)) if (dist(pt, q[q.length - 1]) > eps) q.push(pt);
    if (dist(q[0], q[q.length - 1]) > eps) q.push(q[0]); else q[q.length - 1] = q[0];
    const r = [q[0]];
    for (let i = 1; i < q.length - 1; i++) {
      const a = r[r.length - 1], b = q[i], c = q[i + 1];
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 1e-9) r.push(b);
    }
    r.push(q[q.length - 1]);
    return r;
  }

  // Offset closed CCW poly by d (positive = outward). Miter joins, limit 3, bevel beyond.
  function offset(poly, d) {
    const pts = poly.slice(0, -1), n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
      let t1 = [b[0] - a[0], b[1] - a[1]]; const l1 = Math.hypot(...t1); t1 = [t1[0] / l1, t1[1] / l1];
      let t2 = [c[0] - b[0], c[1] - b[1]]; const l2 = Math.hypot(...t2); t2 = [t2[0] / l2, t2[1] / l2];
      const n1 = [t1[1], -t1[0]], n2 = [t2[1], -t2[0]];
      let bx = n1[0] + n2[0], by = n1[1] + n2[1]; const bl = Math.hypot(bx, by);
      if (bl < 1e-9) { out.push([b[0] + n1[0] * d, b[1] + n1[1] * d]); continue; }
      bx /= bl; by /= bl;
      const cosh = bx * n1[0] + by * n1[1];
      const m = d / Math.max(cosh, 1e-9);
      if (Math.abs(m) > 3 * Math.abs(d)) {
        out.push([b[0] + n1[0] * d, b[1] + n1[1] * d]); out.push([b[0] + n2[0] * d, b[1] + n2[1] * d]);
      } else out.push([b[0] + bx * m, b[1] + by * m]);
    }
    out.push(out[0]);
    const a0 = area(poly), a1 = area(out);
    if (a1 <= 0 || (d < 0 && a1 > a0) || (d > 0 && a1 < a0)) return null;
    return out;
  }

  // ---------------------------------------------------------------- main conversion
  // parsed: result of parseDXF(text). opts: material, units ('auto'|'in'|'mm'), feed, pierce,
  // kerf, margin, lead, closeGaps (in), tol (mm), name, drawing, scale, rotate (deg CCW).
  function convert(parsed, opts) {
    const o = Object.assign({ material: '16ga', units: 'auto', kerf: 1.1, margin: 1.0, lead: 4.0,
      closeGaps: 0, tol: 0.02, scale: 1, rotate: 0, name: 'part', drawing: 'part.dxf' }, opts || {});
    const TB = TABLES[o.table || 'tds'];
    if (!TB) throw new Error('Unknown table ' + o.table);
    const lm = TB !== TABLES.tds;         // any table but the TDS one: the Langmuir, or a format from posts.js (TB.write)
    if (lm && !(opts && opts.kerf)) o.kerf = TB.kerf;
    if (lm && !(opts && opts.margin != null)) o.margin = TB.margin;   // keeps every touch-off on the metal when zero is at the sheet corner
    if (!TB.materials[o.material]) throw new Error('Unknown material ' + o.material);
    const M = Object.assign({}, TB.materials[o.material]);
    if (o.feed) { M.F = o.feed; M.ok = true; }
    if (o.unconfirmed) M.ok = false;            // tuned in the app but not yet marked as a good cut
    if (o.pierce) M.pierce = o.pierce;
    if (lm && o.ph) M.ph = o.ph;
    if (lm && o.ch) M.ch = o.ch;
    const warn = (parsed.notes || []).slice();
    // read one drawing into mm paths: units (from the file or guessed), then scale + rotate
    function toMM(pz, units, scale, rotate, label) {
      const ins = pz.units;
      let raw = readPaths(pz, 1e-3);
      if (!raw.length) throw new Error(label ? `No geometry found in ${label}.` : 'No geometry found in the DXF.');
      let xs = [], ys = [];
      for (const [p] of raw) for (const [x, y] of p) { xs.push(x); ys.push(y); }
      const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      let unit;
      if (units && units !== 'auto') unit = units;
      else if (ins === 1) unit = 'in';
      else if (ins === 4) unit = 'mm';
      else {
        unit = span < 70 ? 'in' : 'mm';
        warn.push(`${label ? label + ': ' : ''}DXF has no units set; guessed ${unit} (part spans ${fx(span, 2)}). Check the size, or set the units.`);
      }
      const S = unit === 'in' ? 25.4 : 1.0;
      raw = readPaths(pz, o.tol / (S * Math.abs(scale || 1)));
      // scale + rotate about the drawing's center (layout is re-zeroed later anyway)
      const k = S * (scale || 1), rot = (rotate || 0) * PI / 180, cr = Math.cos(rot), sr = Math.sin(rot);
      const tfm = (scale === 1 && !rotate)
        ? (([x, y]) => [x * S, y * S])
        : (([x, y]) => { const X = x * k, Y = y * k; return [X * cr - Y * sr, X * sr + Y * cr]; });
      return { paths: raw.map(([p, c]) => [p.map(tfm), c]), unit, ins };
    }
    const bbox = ps => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [p] of ps) for (const [x, y] of p) { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }
      return { x: a, y: b, w: c - a, h: d - b }; };
    const main = toMM(parsed, o.units, o.scale, o.rotate);
    const unit = main.unit, ins = main.ins;
    let paths = main.paths;
    // Nesting: copies of the drawing, plus any other part files, laid out on the sheet.
    let nest = null;
    const nCopies = Math.max(1, Math.min(500, Math.floor(o.copies || 1)));
    const extras = (o.extras || []).filter(x => x && x.parsed && (x.copies || 0) >= 1);
    const gap = Math.max(0, o.gap == null ? 6.35 : o.gap), sheetW = o.sheetW || TB.w;
    if (nCopies > 1 && !extras.length) {   // one drawing: plain grid
      const bb = bbox(paths), pw = bb.w + gap, ph = bb.h + gap;
      const cols = Math.max(1, Math.min(nCopies, Math.floor((sheetW - 2 * o.margin + gap) / pw) || 1));
      const rows = Math.ceil(nCopies / cols);
      const base = paths; paths = [];
      for (let i = 0; i < nCopies; i++) {
        const dx = (i % cols) * pw, dy = Math.floor(i / cols) * ph;
        for (const [p, cl] of base) paths.push([p.map(([x, y]) => [x + dx, y + dy]), cl]);
      }
      nest = { copies: nCopies, cols, rows, gap, w: bb.w, h: bb.h };
      if (cols * pw - gap + 2 * o.margin > sheetW) warn.push('One copy is wider than the sheet width.');
    } else if (extras.length) {            // several drawings: rows, tallest first, filled across the sheet width
      const items = [{ name: o.drawing, paths, n: nCopies }];
      for (const x of extras) items.push({ name: x.name || 'part', n: Math.min(500, Math.floor(x.copies)),
        paths: toMM(x.parsed, x.units || 'auto', x.scale || 1, x.rotate || 0, x.name || 'a part file').paths });
      const inst = [];
      for (const it of items) { it.bb = bbox(it.paths); for (let i = 0; i < it.n; i++) inst.push(it); }
      if (inst.length > 1000) throw new Error('Too many parts to nest (over 1000).');
      inst.sort((p, q) => q.bb.h - p.bb.h);
      let x = 0, y = 0, rowH = 0, rows = 1, maxX = 0;
      const avail = sheetW - 2 * o.margin;
      paths = [];
      for (const it of inst) {
        if (x > 0 && x + it.bb.w > avail) { x = 0; y += rowH + gap; rowH = 0; rows++; }
        if (it.bb.w > avail) warn.push(`${it.name} is wider than the sheet width.`);
        const dx = x - it.bb.x, dy = y - it.bb.y;
        for (const [p, cl] of it.paths) paths.push([p.map(([px, py]) => [px + dx, py + dy]), cl]);
        x += it.bb.w + gap; rowH = Math.max(rowH, it.bb.h); maxX = Math.max(maxX, x - gap);
      }
      nest = { copies: inst.length, rows, gap, w: items[0].bb.w, h: items[0].bb.h, kinds: items.length,
        list: items.map(it => ({ name: it.name, n: it.n, w: it.bb.w, h: it.bb.h })) };
    }
    const ch = chain(paths, 0.05, o.closeGaps * 25.4);
    let loops = ch.loops;
    // Specks: open bits under 0.25 mm long (CAD/trace leftovers) can't be cut; drop them quietly.
    const plen = p => { let L = 0; for (let i = 0; i < p.length - 1; i++) L += dist(p[i], p[i + 1]); return L; };
    const opens = ch.opens.filter(p => plen(p) >= 0.25);
    if (opens.length < ch.opens.length) warn.push(`${ch.opens.length - opens.length} tiny open speck(s) under 0.25 mm were ignored.`);
    if (ch.autoclosed) warn.push(`${ch.autoclosed} contour(s) had a small gap and were closed with a straight line - check them in the sim.`);
    let gapList = [];
    if (opens.length) {
      gapList = opens.map(p => dist(p[0], p[p.length - 1]) / 25.4).sort((a, b) => a - b);
      warn.push(`${opens.length} open path(s) SKIPPED (shown blue in the sim). End gaps ${fx(gapList[0], 3)}-${fx(gapList[gapList.length - 1], 3)} in. ` +
        `Turn on "close gaps" at ${fx(Math.min(0.25, Math.round((gapList[gapList.length - 1] + 0.01) * 100) / 100), 2)} in to close them with a straight line if they should be closed.`);
    }
    loops = loops.map(l => clean(l));
    loops = loops.filter(l => l.length > 3 && Math.abs(area(l)) > 0.01).map(l => (area(l) > 0 ? l : l.slice().reverse()));
    const uniq = [];
    for (const l of loops) if (!uniq.some(u => Math.abs(area(l) - area(u)) < 0.01 && dist(l[0], u[0]) < 0.05)) uniq.push(l);
    if (uniq.length < loops.length) warn.push(`${loops.length - uniq.length} duplicate contour(s) removed.`);
    loops = uniq;
    let bminx = Infinity, bminy = Infinity, bmaxx = -Infinity, bmaxy = -Infinity;
    for (const l of loops) for (const q of l) { bminx = Math.min(bminx, q[0]); bmaxx = Math.max(bmaxx, q[0]); bminy = Math.min(bminy, q[1]); bmaxy = Math.max(bmaxy, q[1]); }
    let partW = loops.length ? bmaxx - bminx : 0, partH = loops.length ? bmaxy - bminy : 0;
    const areas = loops.map(l => Math.abs(area(l)));
    const depth = loops.map((l, i) => loops.reduce((s, m, j) => s + (j !== i && areas[j] > areas[i] && inside(l[0], m) ? 1 : 0), 0));
    const D = o.kerf / 2.0; let contours = [];
    loops.forEach((l, i) => {
      const hole = depth[i] % 2 === 1;
      let off = offset(l, hole ? -D : D);
      if (off === null) {
        warn.push(`A ${hole ? 'hole' : 'part'} near (${fx(l[0][0] / 25.4, 2)}, ${fx(l[0][1] / 25.4, 2)}) in is too small for the kerf and was SKIPPED.`);
        return;
      }
      if (hole) off = off.slice().reverse();
      contours.push({ p: off, hole, depth: depth[i], src: l, srcA: areas[i] });
    });
    let outers = contours.filter(c => !c.hole);
    outers.forEach((c, i) => { c.pid = i; });
    for (const c of contours) if (c.hole) {
      const own = outers.filter(ou => ou.srcA > c.srcA && inside(c.src[0], ou.src));
      c.own = own.length ? own.reduce((b, x) => (x.srcA < b.srcA ? x : b)) : null;
    }
    const allParts = outers.length;
    if (o.keep && o.keep.length) {             // cut only the picked parts (and their holes)
      const K = new Set(o.keep);
      contours = contours.filter(c => (c.hole ? c.own && K.has(c.own.pid) : K.has(c.pid)));
      outers = contours.filter(c => !c.hole);
      if (!outers.length) throw new Error('The picked part is no longer there. Tap Show all.');
      bminx = bminy = Infinity; bmaxx = bmaxy = -Infinity;
      for (const c of contours) for (const q of c.src) { bminx = Math.min(bminx, q[0]); bmaxx = Math.max(bmaxx, q[0]); bminy = Math.min(bminy, q[1]); bmaxy = Math.max(bmaxy, q[1]); }
      partW = bmaxx - bminx; partH = bmaxy - bminy;
    }
    const small = [];
    for (const c of contours) {
      const p = c.p, n = p.length - 1;
      let kk = 0, best = -1;
      for (let i = 0; i < n; i++) { const L = dist(p[i], p[i + 1]); if (L > best) { best = L; kk = i; } }
      const s = p[kk], e = p[kk + 1], m = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
      let t = [e[0] - s[0], e[1] - s[1]]; const tl = Math.hypot(...t); t = [t[0] / tl, t[1] / tl];
      const nrm = [t[1], -t[0]];
      let L = o.lead, pierce;
      if (c.hole) {
        let cx = 0, cy = 0; for (const q of p.slice(0, -1)) { cx += q[0]; cy += q[1]; } cx /= n; cy /= n;
        const rEq = Math.sqrt(Math.abs(area(p)) / PI);
        L = Math.min(o.lead * 0.75, rEq * 0.6);
        pierce = [m[0] + nrm[0] * L, m[1] + nrm[1] * L];
        if (!inside(pierce, p) || rEq < 4) pierce = inside([cx, cy], p) ? [cx, cy] : pierce;
        if (rEq < 2.5) small.push(2 * (rEq + D) / 25.4);
      } else pierce = [m[0] + nrm[0] * L, m[1] + nrm[1] * L];
      c.start = m; c.pierce = pierce;
      c.seq = p.slice(kk + 1, -1).concat(p.slice(0, kk + 1), [m]);
      const ov = o.over == null ? 1.0 : o.over; c.over = [m[0] + t[0] * ov, m[1] + t[1] * ov];
    }
    if (small.length) warn.push(`${small.length} hole(s) about 1/4 in or smaller (smallest ~${fx(Math.min(...small), 3)} in) - plasma may not cut these clean; consider drilling.`);
    const argmin = (arr, f) => arr.reduce((b, x) => (f(x) < f(b) ? x : b));
    let order = [], pos = [0, 0];
    const pend = contours.filter(c => !c.hole);
    const orphans = contours.filter(c => c.hole && !c.own);
    while (pend.length) {
      const ou = argmin(pend, c => dist(pos, c.pierce)); pend.splice(pend.indexOf(ou), 1);
      const hs = contours.filter(c => c.hole && c.own === ou);
      while (hs.length) { const h = argmin(hs, c => dist(pos, c.pierce)); hs.splice(hs.indexOf(h), 1); order.push(h); pos = h.start; }
      order.push(ou); pos = ou.start;
    }
    order = orphans.concat(order);
    if (!order.length) throw new Error('Nothing to cut: no closed shapes were found.' + (opens.length ? ' All paths are open - try closing gaps.' : ''));
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const c of order) for (const q of c.p.concat([c.pierce])) {
      minx = Math.min(minx, q[0]); maxx = Math.max(maxx, q[0]); miny = Math.min(miny, q[1]); maxy = Math.max(maxy, q[1]);
    }
    const ox = o.margin - minx, oy = o.margin - miny;
    const W = maxx - minx + o.margin, H = maxy - miny + o.margin;
    if (lm) {
      const lw = o.sheetW || TB.w, lh = o.sheetH || TB.h;
      if (W > lw + 0.01 || H > lh + 0.01) warn.push(`Layout is ${fx(W / 25.4, 1)} x ${fx(H / 25.4, 1)} in - bigger than the ${+fx(lw / 25.4, 2)} x ${+fx(lh / 25.4, 2)} in sheet size set under Nesting.`);
      if (o.z !== false && M.ch >= M.ph) warn.push('Cut height should be lower than pierce height. Check the numbers under Advanced.');
    } else if (W > TABLE_MM || H > TABLE_MM) warn.push(`Layout is ${fx(W / 25.4, 1)} x ${fx(H / 25.4, 1)} in - bigger than the 60 x 60 table. Nest long parts at 45 deg.`);
    const sh = q => [q[0] + ox, q[1] + oy];
    const fm = v => (Math.abs(v) >= 5e-4 ? fx(v, 3).replace(/0+$/, '').replace(/\.$/, '') : '0');
    const F = Math.trunc(M.F);
    const nParts = order.filter(c => !c.hole).length, nHoles = order.length - nParts;
    let gcode, sim;
    if (TB.write) {
      const w = TB.write({ o, M, W, H, order, sh, nest, nParts, nHoles });
      gcode = w.gcode; warn.unshift(...w.warn);
      sim = simulate(w.simText, w.U);
    } else if (lm) {
      gcode = fireControl({ o, M, W, H, order, sh, nest, nParts, nHoles });
      sim = simulate(gcode, 25.4);
    } else {
    const hdr = [
      '(Made by TDS Plasma app (c) 2026 Mike Edwards - Fusion OpenBuilds GRBL post format)',
      '(OpenBuilds CNC : GRBL/BlackBox)', '(Units = mm)', '(Laser UsePierce = true)', '',
      `(Drawing name : ${o.drawing})`, `(Program Name : ${o.name})`,
      `(Stock : XxYxZ : ${fx(W, 0)}x${fx(H, 0)} mm = ${fx(W / 25.4, 2)} x ${fx(H / 25.4, 2)} in)`,
      `(Material : ${M.note})`, `(Contours : ${nParts} parts, ${nHoles} holes - holes cut first)`,
      `(  Tool 1: Plasma Cutter, kerf ${pyf(o.kerf)} mm - kerf comp applied in the path)`];
    if (nest && nest.list) { hdr.push(`(Nested : ${nest.copies} parts from ${nest.kinds} files, ${nest.rows} rows, ${fx(nest.gap / 25.4, 3)} in gap)`);
      for (const it of nest.list) hdr.push(`(  ${it.n} x ${String(it.name).replace(/[()]/g, '')})`); }
    else if (nest) hdr.push(`(Nested : ${nest.copies} copies, ${nest.cols} across x ${nest.rows} rows, ${fx(nest.gap / 25.4, 3)} in gap)`);
    if (o.scale !== 1 || o.rotate) hdr.push(`(Scaled ${pyf(o.scale)}x, rotated ${pyf(o.rotate)} deg from the DXF)`);
    hdr.push('', 'G90 G94 G17', 'G21', '',
      `(plasma pierce height ${pyf(M.ph)})`, '(plasma topHeight 0)', `(plasma cutHeight ${pyf(M.ch)})`,
      `(plasma pierceTime ${pyf(M.pierce)})`);
    if (!M.ok) hdr.push(`(feed ${F} mm/min is a STARTING POINT - not confirmed on this table)`);
    hdr.push('', 'G54', '(Plasma cutting with GRBL.)', '(Using torch height probe and pierce delay.)', 'G53 G0 Z-10');
    const body = [];
    order.forEach((c, i) => {
      const pz = sh(c.pierce);
      if (i === 0) body.push(`G0 X${fm(pz[0])} Y${fm(pz[1])} F2000`, `G0 X${fm(pz[0])} Y${fm(pz[1])} Z15`);
      else body.push(`G0 X${fm(pz[0])} Y${fm(pz[1])}`);
      body.push(`G0 Z${fm(M.ph)}`, '', 'G38.2 Z-15 F100', 'G10 L20 P0 Z-5',
        `G0 X${fm(pz[0])} Y${fm(pz[1])} Z${fm(M.ph)}  ; force position after probe and move to pierceheight`,
        i === 0 ? 'M3 S1000' : 'M3', `G4 P${pyf(M.pierce)}`, `G1 Z${fm(M.ch)} F${F}`);
      const st = sh(c.start); body.push(`G1 X${fm(st[0])} Y${fm(st[1])}`);
      for (const q0 of c.seq) { const q = sh(q0); body.push(`X${fm(q[0])} Y${fm(q[1])}`); }
      const ov = sh(c.over); body.push(`X${fm(ov[0])} Y${fm(ov[1])}`);
      body.push('M5', i < order.length - 1 ? 'G0 Z5' : 'G0 Z15');
    });
    const tail = ['', 'M5', 'G53 G0 Z-10', 'G0 X0 Y0', 'M30'];
    gcode = hdr.concat(body, tail).join('\n') + '\n';
    sim = simulate(gcode);
    }
    return {
      table: o.table || 'tds', gcode, sim, warnings: warn, unit, ins, W, H, F, partW: nest ? nest.w : partW, partH: nest ? nest.h : partH, nest, scale: o.scale, rotate: o.rotate, material: M, nParts, nHoles,
      skipped: opens.map(p => p.map(sh)),
      contours: order.map(c => ({ hole: c.hole, pid: c.hole ? (c.own ? c.own.pid : null) : c.pid, p: c.p.map(sh), pierce: sh(c.pierce) })),
      allParts,
    };
  }

  // ---------------------------------------------------------------- Langmuir FireControl output (inches)
  // Matches the output of Langmuir's own Fusion post (v1.6-af) line for line: version code first, touch-off with
  // G92 / G38.2 / G38.4 / G92, springback, pierce height, M3, G4, cut height, H1 (height control on), cut, H0, M5,
  // 1 in retract, then M30 and a whole-number (PS<top cut speed>) as the last line. No G53, G54 or G10 here: those
  // belong to the TDS table's controller.
  function fireControl({ o, M, W, H, order, sh, nest, nParts, nHoles }) {
    const num = v => { let s = v.toFixed(4).replace(/0+$/, ''); if (s === '-0.') s = '0.'; return s; };   // 1.25, 3., 0.
    const f4 = mm => num(mm / 25.4);
    // Comments: letters, digits and a few safe marks only. ! ~ and ? act as live commands on GRBL-type controllers.
    const txt = s => String(s).replace(/[^A-Za-z0-9 .,_\/-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    const F = Math.max(1, +(M.F / 25.4).toFixed(1)), z = o.z !== false, thc = z && o.thc !== false;
    const sb = o.springback == null ? 0.02 : o.springback / 25.4;
    const g = ['(v1.6-af)',
      '(TDS Plasma app, copyright 2026 Mike Edwards)',
      '(FOR LANGMUIR FIRECONTROL ONLY)',
      `(Drawing ${txt(o.drawing)})`, `(Program ${txt(o.name)})`,
      `(Material ${txt(M.note)}, about ${M.amps} amps)`,
      `(Sheet needed ${fx((W + o.margin) / 25.4, 2)} x ${fx((H + o.margin) / 25.4, 2)} in)`,
      `(${nParts} parts, ${nHoles} holes, holes cut first)`];
    if (nest) g.push(`(Nested ${nest.copies} parts, ${fx(nest.gap / 25.4, 3)} in gap)`);
    if (o.scale !== 1 || o.rotate) g.push(`(Scaled ${+(o.scale * 100).toFixed(2)} percent, rotated ${+(o.rotate || 0).toFixed(2)} deg)`);
    g.push(`(Kerf ${fx(o.kerf / 25.4, 3)} in, already in the path)`);
    if (!z) g.push('(Z OFF, no touch-off and no height moves)');
    else if (!thc) g.push('(Torch height control OFF)');
    if (!M.ok) g.push('(Feed is a starting point, not confirmed)');
    g.push('G90 G94', 'G17', 'G20', 'H0');
    for (const c of order) {
      const p = sh(c.pierce);
      g.push('', `G0 X${f4(p[0])} Y${f4(p[1])}`);
      if (z) g.push('G92 Z0.', 'G38.2 Z-5. F100.', 'G38.4 Z0.5 F20.', 'G92 Z0.', `G0 Z${num(sb)} (IHS Springback + Backlash)`, 'G92 Z0.', `G0 Z${f4(M.ph)} (Pierce Height)`);
      g.push('M3', `G4 P${+M.pierce}`);
      if (z) g.push(`G0 Z${f4(M.ch)} (Cut Height)`);
      if (thc) g.push('H1');
      let last = null, first = true;
      for (const q0 of [c.start, ...c.seq, c.over]) {
        const q = sh(q0), xy = `X${f4(q[0])} Y${f4(q[1])}`;
        if (xy !== last) { g.push(`G1 ${xy}${first ? ' F' + (Number.isInteger(F) ? F + '.' : F) : ''}`); first = false; }
        last = xy;
      }
      g.push('H0', 'M5');
      if (z) g.push('G0 Z1.');
    }
    g.push('', 'M30', `(PS${Math.round(F)})`);
    return g.join('\n') + '\n';
  }

  // ---------------------------------------------------------------- backplot sim
  // U: mm per program unit (25.4 for the inch FireControl programs)
  function simulate(gcode, U = 1) {
    let x = 0, y = 0, z = 0, torch = false, feed = 0, mode = 'G0', tc = 0, tr = 0, td = 0, cut = 0;
    const issues = [], pierces = [], cuts = [], rapids = [];
    gcode.split('\n').forEach((raw, idx) => {
      const n = idx + 1, l = raw.split(';')[0].trim();
      if (!l || l.startsWith('(')) return;
      if (/^M3(\s|$)/.test(l)) { torch = true; pierces.push([x, y]); return; }
      if (l.startsWith('M5')) { torch = false; return; }
      const m4 = /^G4 P([\d.]+)/.exec(l); if (m4) { td += parseFloat(m4[1]); return; }
      if (l.startsWith('G38') || l.startsWith('G10') || l.startsWith('G53') || l.startsWith('G92')) return;
      const gm = /^G(\d+)/.exec(l); if (gm) mode = 'G' + gm[1];
      const d = {}; let mm; const re = /([XYZF])(-?[\d.]+)/g;
      while ((mm = re.exec(l))) d[mm[1]] = parseFloat(mm[2]) * U;
      if ('F' in d) feed = d.F;
      const nx = 'X' in d ? d.X : x, ny = 'Y' in d ? d.Y : y, nz = 'Z' in d ? d.Z : z;
      const Lxy = Math.hypot(nx - x, ny - y);
      if (mode === 'G0') {
        if (torch && Lxy > 0) issues.push(`line ${n}: rapid with torch ON`);
        tr += Lxy / 8000 * 60; if (Lxy > 0) rapids.push([x, y, nx, ny]);
      } else {
        if (!torch && Lxy > 0) issues.push(`line ${n}: feed move with torch OFF`);
        if (torch && Lxy > 0) { cut += Lxy; cuts.push([x, y, nx, ny]); }
        tc += Math.hypot(nx - x, ny - y, nz - z) / Math.max(feed, 1) * 60;
      }
      x = nx; y = ny; z = nz;
    });
    return { cutIn: cut / 25.4, min: (tc + tr + td) / 60, pierces, issues, cuts, rapids };
  }

  // Text report in the same shape as the skill's printout
  function report(r) {
    const L = [];
    L.push(`UNITS  : DXF in ${r.unit} ($INSUNITS=${r.ins})`);
    L.push(`SIZE   : ${fx(r.W / 25.4, 2)} x ${fx(r.H / 25.4, 2)} in  (${fx(r.W, 0)} x ${fx(r.H, 0)} mm)`);
    L.push(`PARTS  : ${r.nParts}  HOLES: ${r.nHoles}  PIERCES: ${r.sim.pierces.length}`);
    L.push(`CUT    : ${fx(r.sim.cutIn, 1)} in, ~${fx(r.sim.min, 1)} min at F${r.F}` + (r.material.ok ? '' : '  (feed NOT confirmed)'));
    L.push('CHECKS : ' + (r.sim.issues.length ? r.sim.issues.join('; ') : 'no torch-on rapids, no torch-off feed moves, arcs n/a (all G1)'));
    for (const w of r.warnings) L.push('WARN   : ' + w);
    return L.join('\n');
  }

  const api = { MATERIALS, TABLES, parseDXF, readPaths, convert, simulate, report, TABLE_MM, _geo: { clean, offset, area, inside, chain } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TDSPlasma = api;
})(typeof self !== 'undefined' ? self : this);
