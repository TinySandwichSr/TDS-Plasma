/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
/* TDS plasma importers: SVG and STL -> the same path list the DXF reader gives the engine.
 * Output: { paths: [[points_mm, closed], ...], units: 4 (mm), notes: [warnings] }
 * Works in a browser or in Node, no dependencies.
 */
(function (root) {
  'use strict';
  const TOL = 0.02;   // mm, curve flattening tolerance (same as the DXF path)

  // ------------------------------------------------------------------ affine 2x3 [a b c d e f]
  const I = [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const ap = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

  function parseTransform(s) {
    let m = I.slice();
    if (!s) return m;
    const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g; let t;
    while ((t = re.exec(s))) {
      const a = (t[2].match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || []).map(Number);
      let n = I;
      switch (t[1]) {
        case 'matrix': if (a.length === 6) n = a; break;
        case 'translate': n = [1, 0, 0, 1, a[0] || 0, a[1] || 0]; break;
        case 'scale': n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
        case 'rotate': {
          const r = (a[0] || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
          n = [c, sn, -sn, c, 0, 0];
          if (a.length >= 3) n = mul(mul([1, 0, 0, 1, a[1], a[2]], n), [1, 0, 0, 1, -a[1], -a[2]]);
          break;
        }
        case 'skewX': n = [1, 0, Math.tan((a[0] || 0) * Math.PI / 180), 1, 0, 0]; break;
        case 'skewY': n = [1, Math.tan((a[0] || 0) * Math.PI / 180), 0, 1, 0, 0]; break;
      }
      m = mul(m, n);
    }
    return m;
  }

  // ------------------------------------------------------------------ curve flattening (in mm)
  function flatCubic(p0, p1, p2, p3, tol, out, depth) {
    const dx = p3[0] - p0[0], dy = p3[1] - p0[1], L = Math.hypot(dx, dy);
    const dd = q => (L < 1e-12 ? Math.hypot(q[0] - p0[0], q[1] - p0[1]) : Math.abs((q[0] - p0[0]) * dy - (q[1] - p0[1]) * dx) / L);
    if (depth > 18 || Math.max(dd(p1), dd(p2)) <= tol) { out.push(p3); return; }
    const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const a = m(p0, p1), b = m(p1, p2), c = m(p2, p3), ab = m(a, b), bc = m(b, c), mid = m(ab, bc);
    flatCubic(p0, a, ab, mid, tol, out, depth + 1);
    flatCubic(mid, bc, c, p3, tol, out, depth + 1);
  }

  // SVG elliptical arc -> cubic Bezier segments, in local coordinates
  function arcToCubics(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
    if (!rx || !ry) return [[[x1, y1], [x1, y1], [x2, y2], [x2, y2]]];
    rx = Math.abs(rx); ry = Math.abs(ry);
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let co = Math.sqrt(Math.max(0, num / den)); if (fa === fs) co = -co;
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2))), h = dt / n, k = 4 / 3 * Math.tan(h / 4);
    const pt = t => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
    const dv = t => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
    const segs = [];
    for (let i = 0; i < n; i++) {
      const a = t1 + h * i, b = a + h, pa = pt(a), pb = pt(b), da = dv(a), db = dv(b);
      segs.push([pa, [pa[0] + k * da[0], pa[1] + k * da[1]], [pb[0] - k * db[0], pb[1] - k * db[1]], pb]);
    }
    if (segs.length) segs[segs.length - 1][3] = [x2, y2];
    return segs;
  }

  // Path data -> list of subpaths, each {segs: [['L',p] | ['C',c1,c2,p]], start, closed}, local coords
  function parsePathD(d) {
    let i = 0; const s = d || '';
    const ws = () => { while (i < s.length && /[\s,]/.test(s[i])) i++; };
    const num = () => {
      ws(); const m = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/.exec(s.slice(i, i + 40));
      if (!m) return null; i += m[0].length; return parseFloat(m[0]);
    };
    const flag = () => { ws(); const c = s[i]; if (c === '0' || c === '1') { i++; return c === '1'; } return null; };
    const subs = []; let cur = null, cmd = null, x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
    const start = (px, py) => { cur = { start: [px, py], segs: [], closed: false }; subs.push(cur); sx = px; sy = py; };
    const line = (px, py) => { if (!cur) start(x, y); cur.segs.push(['L', [px, py]]); };
    const cubic = (c1, c2, p) => { if (!cur) start(x, y); cur.segs.push(['C', c1, c2, p]); };
    while (i < s.length) {
      ws(); if (i >= s.length) break;
      if (/[A-Za-z]/.test(s[i])) { cmd = s[i++]; if (cmd === 'Z' || cmd === 'z') { if (cur) { cur.closed = true; } x = sx; y = sy; cur = null; lc = lq = null; continue; } }
      else if (cmd === null) break;
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      const save = i;
      if (C === 'M') {
        const a = num(), b = num(); if (a === null || b === null) break;
        x = ox + a; y = oy + b; start(x, y); cmd = rel ? 'l' : 'L'; lc = lq = null;
      } else if (C === 'L') { const a = num(), b = num(); if (b === null) break; x = ox + a; y = oy + b; line(x, y); lc = lq = null; }
      else if (C === 'H') { const a = num(); if (a === null) break; x = ox + a; line(x, y); lc = lq = null; }
      else if (C === 'V') { const a = num(); if (a === null) break; y = oy + a; line(x, y); lc = lq = null; }
      else if (C === 'C') {
        const v = [num(), num(), num(), num(), num(), num()]; if (v[5] === null) break;
        const c1 = [ox + v[0], oy + v[1]], c2 = [ox + v[2], oy + v[3]]; x = ox + v[4]; y = oy + v[5];
        cubic(c1, c2, [x, y]); lc = c2; lq = null;
      } else if (C === 'S') {
        const v = [num(), num(), num(), num()]; if (v[3] === null) break;
        const c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y], c2 = [ox + v[0], oy + v[1]]; x = ox + v[2]; y = oy + v[3];
        cubic(c1, c2, [x, y]); lc = c2; lq = null;
      } else if (C === 'Q' || C === 'T') {
        let q;
        if (C === 'Q') { const v = [num(), num(), num(), num()]; if (v[3] === null) break; q = [ox + v[0], oy + v[1]]; var nx = ox + v[2], ny = oy + v[3]; }
        else { const v = [num(), num()]; if (v[1] === null) break; q = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y]; nx = ox + v[0]; ny = oy + v[1]; }
        cubic([x + 2 / 3 * (q[0] - x), y + 2 / 3 * (q[1] - y)], [nx + 2 / 3 * (q[0] - nx), ny + 2 / 3 * (q[1] - ny)], [nx, ny]);
        x = nx; y = ny; lq = q; lc = null;
      } else if (C === 'A') {
        const rx = num(), ry = num(), rot = num(), fa = flag(), fs = flag(), a = num(), b = num();
        if (b === null || fa === null || fs === null) break;
        const nx2 = ox + a, ny2 = oy + b;
        for (const sg of arcToCubics(x, y, rx, ry, rot * Math.PI / 180, fa, fs, nx2, ny2)) cubic(sg[1], sg[2], sg[3]);
        x = nx2; y = ny2; lc = lq = null;
      } else break;
      if (i === save) break;
    }
    return subs;
  }

  // ------------------------------------------------------------------ SVG
  const LEN = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };
  function parseLen(v) {
    const m = /^\s*([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)\s*(mm|cm|in|pt|pc|px|%)?\s*$/.exec(v || '');
    if (!m) return null; return { v: parseFloat(m[1]), u: m[2] || '' };
  }
  const SKIP = new Set(['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker', 'metadata', 'title', 'desc', 'style', 'script', 'linearGradient', 'radialGradient', 'filter', 'foreignObject']);

  function attrsOf(s) {
    const a = {}; const re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let m;
    while ((m = re.exec(s))) a[m[1]] = m[3] !== undefined ? m[3] : m[4];
    if (a.style) for (const kv of a.style.split(';')) { const [k, v] = kv.split(':').map(x => x && x.trim()); if (k && v && !(k in a)) a[k] = v; }
    return a;
  }

  function importSVG(text) {
    const notes = [], out = [];
    const body = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
    const tagRe = /<(\/?)([\w:.-]+)([^>]*?)(\/?)>/g;
    const stack = []; let m, skip = 0, rootSet = false, unitMM = 25.4 / 96, texts = 0, uses = 0, images = 0;
    let base = I.slice();
    const emit = (subs, M) => {
      for (const sp of subs) {
        const p0 = ap(M, sp.start), pts = [p0]; let last = p0;
        for (const sg of sp.segs) {
          if (sg[0] === 'L') { last = ap(M, sg[1]); pts.push(last); }
          else { const c1 = ap(M, sg[1]), c2 = ap(M, sg[2]), p = ap(M, sg[3]); flatCubic(last, c1, c2, p, TOL, pts, 0); last = p; }
        }
        if (sp.closed && Math.hypot(pts[0][0] - last[0], pts[0][1] - last[1]) > 1e-9) pts.push(pts[0]);
        if (pts.length > 1) out.push([pts.map(([x, y]) => [x, -y]), sp.closed || Math.hypot(pts[0][0] - last[0], pts[0][1] - last[1]) < 1e-6]);
      }
    };
    const n = (a, k, d = 0) => { const L = parseLen(a[k]); return L ? L.v : d; };
    while ((m = tagRe.exec(body))) {
      const [, close, rawName, attrStr, self] = m, name = rawName.replace(/^svg:/, '');
      if (close) { const top = stack.pop(); if (top && top.skip) skip--; continue; }
      const a = attrsOf(attrStr);
      const hidden = a.display === 'none' || a.visibility === 'hidden';
      const isSkip = SKIP.has(name) || hidden;
      const parentM = stack.length ? stack[stack.length - 1].M : base;
      let M = mul(parentM, parseTransform(a.transform));
      if (name === 'svg' && !rootSet) {
        rootSet = true;
        const W = parseLen(a.width), H = parseLen(a.height);
        const vb = (a.viewBox || '').trim().split(/[\s,]+/).map(Number);
        let sx = null, sy = null, tx = 0, ty = 0;
        if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
          tx = -vb[0]; ty = -vb[1];
          if (W && W.u !== '%' ) sx = W.v * LEN[W.u] / vb[2];
          if (H && H.u !== '%') sy = H.v * LEN[H.u] / vb[3];
          if (sx === null && sy !== null) sx = sy; if (sy === null && sx !== null) sy = sx;
        }
        if (sx === null) {
          sx = sy = 25.4 / 96;
          if (!W || !W.u || W.u === 'px' || W.u === '%') notes.push('SVG has no real-world size (mm or in), so it was read at 96 px per inch. Check the size, and use Scale if it is off (Illustrator files are often 72 per inch: scale 133.33%).');
        }
        unitMM = Math.sqrt(Math.abs(sx * sy));
        base = [sx, 0, 0, sy, tx * sx, ty * sy];
        M = mul(base, parseTransform(a.transform));
      }
      const entry = { M, skip: isSkip };
      if (isSkip) skip++;
      if (!self) stack.push(entry); else if (isSkip) skip--;
      if (skip > 0 || isSkip) continue;
      let subs = null;
      if (name === 'path') subs = parsePathD(a.d);
      else if (name === 'rect') {
        const x = n(a, 'x'), y = n(a, 'y'), w = n(a, 'width'), h = n(a, 'height');
        let rx = a.rx !== undefined ? n(a, 'rx') : (a.ry !== undefined ? n(a, 'ry') : 0), ry = a.ry !== undefined ? n(a, 'ry') : rx;
        rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
        if (w > 0 && h > 0) subs = parsePathD(rx > 0 || ry > 0
          ? `M${x + rx},${y} H${x + w - rx} A${rx},${ry} 0 0 1 ${x + w},${y + ry} V${y + h - ry} A${rx},${ry} 0 0 1 ${x + w - rx},${y + h} H${x + rx} A${rx},${ry} 0 0 1 ${x},${y + h - ry} V${y + ry} A${rx},${ry} 0 0 1 ${x + rx},${y} Z`
          : `M${x},${y} H${x + w} V${y + h} H${x} Z`);
      } else if (name === 'circle' || name === 'ellipse') {
        const cx = n(a, 'cx'), cy = n(a, 'cy'), rx = name === 'circle' ? n(a, 'r') : n(a, 'rx'), ry = name === 'circle' ? rx : n(a, 'ry');
        if (rx > 0 && ry > 0) subs = parsePathD(`M${cx + rx},${cy} A${rx},${ry} 0 0 1 ${cx},${cy + ry} A${rx},${ry} 0 0 1 ${cx - rx},${cy} A${rx},${ry} 0 0 1 ${cx},${cy - ry} A${rx},${ry} 0 0 1 ${cx + rx},${cy} Z`);
      } else if (name === 'line') subs = parsePathD(`M${n(a, 'x1')},${n(a, 'y1')} L${n(a, 'x2')},${n(a, 'y2')}`);
      else if (name === 'polyline' || name === 'polygon') {
        const v = (a.points || '').match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
        if (v.length >= 4) subs = parsePathD('M' + v.join(' ') + (name === 'polygon' ? ' Z' : ''));
      } else if (name === 'text' || name === 'tspan') { if (name === 'text') texts++; }
      else if (name === 'use') uses++;
      else if (name === 'image') images++;
      if (subs) emit(subs, M);
    }
    if (texts) notes.push(`${texts} text item(s) were not cut. Convert text to paths (outlines) in your drawing program first.`);
    if (uses) notes.push(`${uses} linked copy item(s) (<use>) were not cut. Unlink or expand them in your drawing program first.`);
    if (images) notes.push(`${images} picture(s) inside the SVG were ignored. Only vector shapes are cut.`);
    if (!rootSet) throw new Error('That file is not an SVG drawing.');
    return { paths: out, units: 4, notes, kind: 'svg' };
  }

  // ------------------------------------------------------------------ STL (flat parts)
  function stlTriangles(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    const tris = [];
    if (u8.length >= 84) {
      const n = dv.getUint32(80, true);
      if (84 + n * 50 === u8.length) {
        for (let t = 0; t < n; t++) {
          const o = 84 + t * 50 + 12, v = [];
          for (let k = 0; k < 3; k++) v.push([dv.getFloat32(o + k * 12, true), dv.getFloat32(o + k * 12 + 4, true), dv.getFloat32(o + k * 12 + 8, true)]);
          tris.push(v);
        }
        return tris;
      }
    }
    const txt = new TextDecoder().decode(u8);
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g; let m, cur = [];
    while ((m = re.exec(txt))) { cur.push([+m[1], +m[2], +m[3]]); if (cur.length === 3) { tris.push(cur); cur = []; } }
    if (!tris.length) throw new Error('That file is not an STL, or it has no triangles.');
    return tris;
  }

  function importSTL(buf) {
    const tris = stlTriangles(buf), notes = [];
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) for (const v of t) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); }
    const ext = [0, 1, 2].map(k => mx[k] - mn[k]);
    const ax = ext.indexOf(Math.min(...ext));                 // thickness axis
    const u = (ax + 1) % 3, w = (ax + 2) % 3;                 // view from +axis, not mirrored
    const top = mx[ax], eps = Math.max(1e-4, ext[ax] * 1e-4), q = 1e4;
    const key = v => Math.round(v[u] * q) + ',' + Math.round(v[w] * q);
    const edges = new Map(); let topTris = 0, slanted = 0, midFlat = 0;
    for (const t of tris) {
      const e1 = t[1].map((x, k) => x - t[0][k]), e2 = t[2].map((x, k) => x - t[0][k]);
      const nrm = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const nl = Math.hypot(...nrm); if (nl < 1e-12) continue;
      const along = Math.abs(nrm[ax]) / nl;
      if (along > 1e-3 && along < 1 - 1e-3) slanted++;
      if (!t.every(v => Math.abs(v[ax] - top) <= eps)) { if (along > 1 - 1e-3 && !t.every(v => Math.abs(v[ax] - mn[ax]) <= eps)) midFlat++; continue; }
      topTris++;
      for (let i = 0; i < 3; i++) {
        const a = key(t[i]), b = key(t[(i + 1) % 3]); if (a === b) continue;
        const k2 = a < b ? a + '|' + b : b + '|' + a;
        const e = edges.get(k2); if (e) e.n++; else edges.set(k2, { n: 1, a: [t[i][u], t[i][w]], b: [t[(i + 1) % 3][u], t[(i + 1) % 3][w]], ka: a, kb: b });
      }
    }
    if (!topTris) throw new Error('Could not find a flat top face in this STL. Only flat plate parts can be cut.');
    // boundary edges appear once; chain them into loops
    const adj = new Map(), bnd = [];
    for (const e of edges.values()) if (e.n === 1) bnd.push(e);
    for (const e of bnd) { for (const k of [e.ka, e.kb]) { if (!adj.has(k)) adj.set(k, []); adj.get(k).push(e); } }
    const used = new Set(), paths = [];
    for (const e0 of bnd) {
      if (used.has(e0)) continue;
      used.add(e0); const pts = [e0.a, e0.b]; let endK = e0.kb; const startK = e0.ka;
      for (let guard = 0; guard < bnd.length && endK !== startK; guard++) {
        const nx = (adj.get(endK) || []).find(e => !used.has(e)); if (!nx) break;
        used.add(nx);
        if (nx.ka === endK) { pts.push(nx.b); endK = nx.kb; } else { pts.push(nx.a); endK = nx.ka; }
      }
      const closed = endK === startK;
      if (closed) pts[pts.length - 1] = pts[0];
      paths.push([pts, closed]);
    }
    notes.push(`STL files have no units; read as millimetres (${ext[u].toFixed(1)} x ${ext[w].toFixed(1)}, ${ext[ax].toFixed(2)} thick). If the size is wrong, set Drawing units to Inches.`);
    if (slanted || midFlat || ext[ax] > 0.2 * Math.min(ext[u], ext[w])) notes.push('This STL is not a plain flat plate (it has slopes, bends or steps). Only the outline of its top face is cut - check it in the sim.');
    return { paths, units: 4, notes, kind: 'stl', thickness: ext[ax] };
  }

  // ------------------------------------------------------------------ entry: pick by name/content
  function detectKind(name, firstBytes) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (ext === 'svg' || ext === 'stl' || ext === 'dxf') return ext;
    if (['gcode', 'nc', 'tap', 'ngc', 'cnc', 'gc'].includes(ext)) return 'gcode';
    const head = firstBytes || '';
    if (/<svg[\s>]/i.test(head)) return 'svg';
    if (/^\s*solid\s/i.test(head) && /facet/i.test(head)) return 'stl';
    if (/^\s*0\s*[\r\n]+\s*SECTION/.test(head)) return 'dxf';
    if (root.TDSGcode ? root.TDSGcode.looksLikeGcode(head) : /^\s*(N\d+\s*)?G\d/im.test(head)) return 'gcode';
    return null;
  }

  const api = { importSVG, importSTL, detectKind, parsePathD, parseTransform };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TDSImport = api;
})(typeof self !== 'undefined' ? self : this);
