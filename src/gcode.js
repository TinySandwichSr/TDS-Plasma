/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
/* TDS plasma G-code editor: open an existing plasma program, preview it, scale / rotate it,
 * re-zero it to the corner, and optionally swap the cut feed and pierce delay.
 * Everything else in the file (probe, heights, comments, M-codes) is kept as is.
 * Works in a browser or in Node, no dependencies.
 */
(function (root) {
  'use strict';
  const NUM = /^[-+]?(\d+\.?\d*|\.\d+)$/;
  const NOXY = new Set([10, 28, 30, 53, 92]);          // G-codes whose X/Y are not part positions

  // split a line into code words and the comment part (kept verbatim)
  function splitLine(raw) {
    let code = '', cmt = '', depth = 0;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (depth === 0 && c === ';') { cmt += raw.slice(i); break; }
      if (c === '(') depth++;
      if (depth > 0) cmt += c; else code += c;
      if (c === ')' && depth > 0) depth--;
    }
    const words = [];
    const re = /([A-Za-z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g; let m;
    while ((m = re.exec(code))) words.push({ L: m[1].toUpperCase(), v: parseFloat(m[2]), raw: m[0] });
    return { words, cmt, code };
  }

  function arcPoints(x0, y0, x1, y1, cx, cy, cw, n) {
    let a0 = Math.atan2(y0 - cy, x0 - cx), a1 = Math.atan2(y1 - cy, x1 - cx);
    const r = Math.hypot(x0 - cx, y0 - cy);
    if (cw) { while (a1 >= a0 - 1e-12) a1 -= 2 * Math.PI; } else { while (a1 <= a0 + 1e-12) a1 += 2 * Math.PI; }
    if (Math.hypot(x1 - x0, y1 - y0) < 1e-9) a1 = a0 + (cw ? -2 : 2) * Math.PI;   // full circle
    const sweep = a1 - a0, k = n || Math.max(4, Math.ceil(Math.abs(sweep) * Math.max(r, 1) / 2));
    const pts = [];
    for (let i = 1; i <= k; i++) { const a = a0 + sweep * i / k; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    pts[pts.length - 1] = [x1, y1];
    return { pts, len: Math.abs(sweep) * r };
  }
  function arcCenter(x0, y0, x1, y1, w, cw) {
    if (w.I !== undefined || w.J !== undefined) return [x0 + (w.I || 0), y0 + (w.J || 0)];
    if (w.R === undefined) return null;
    const R = w.R, dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
    if (d < 1e-12) return null;
    const h = Math.sqrt(Math.max(0, R * R - d * d / 4)), sgn = (cw ? 1 : -1) * (R < 0 ? -1 : 1);
    return [x0 + dx / 2 + sgn * h * dy / d, y0 + dy / 2 - sgn * h * dx / d];
  }

  // What turns the torch on and off. M3 and M5, except in the formats from posts.js that use other codes.
  const isTorchmate = head => /^\s*G7[01]\b/m.test(head) && /^\s*M64\b/m.test(head);      // .gm files carry no notes
  function torchCodes(lines) {
    const head = lines.slice(0, 60).join('\n'), f = (/^\s*[(;]\s*FORMAT (\w+) - for /m.exec(head) || [])[1], has = (w, L, v) => w.some(x => x.L === L && x.v === v);
    if (f === 'avid') return [w => has(w, 'M', 62) && has(w, 'P', 3), w => has(w, 'M', 63) && has(w, 'P', 3)];
    if (f === 'tormach') return [w => has(w, 'G', 16), w => has(w, 'M', 205)];
    if (f === 'wincnc') return [w => has(w, 'M', 61), w => has(w, 'M', 62)];
    if (f === 'torchmate4') return [(w, raw) => has(w, 'M', 50) || /^\(TORCH ON/.test(raw), (w, raw) => has(w, 'M', 51) || /^\(TORCH OFF/.test(raw)];
    if (isTorchmate(head)) return [w => has(w, 'M', 64), w => has(w, 'M', 65)];
    return [w => has(w, 'M', 3) || has(w, 'M', 4), w => has(w, 'M', 5)];
  }

  // Walk the program. onMove(type, x0, y0, x1, y1, words, torch, cw) for every XY move (program units).
  function walk(lines, cb) {
    let x = 0, y = 0, mode = 1, abs = true, torch = false, inch = false, feed = 0;
    const [isOn, isOff] = torchCodes(lines);
    lines.forEach((raw, idx) => {
      const { words } = splitLine(raw);
      const on = isOn(words, raw), off = isOff(words, raw);
      if (!words.length && !on && !off) { cb.line && cb.line(idx, null); return; }
      const g = words.filter(w => w.L === 'G').map(w => w.v);
      for (const v of g) {
        if (v === 0 || v === 1 || v === 2 || v === 3) mode = v;
        if (v === 90) abs = true; if (v === 91) abs = false;
        if (v === 20 || v === 70) inch = true; if (v === 21 || v === 71) inch = false;
        if (v === 38.2 || v === 38.3 || v === 38.4 || v === 38.5) mode = -1;   // probe: not an XY move
      }
      const M = words.filter(w => w.L === 'M').map(w => w.v);
      const W = {}; for (const w of words) if (!(w.L in W)) W[w.L] = w.v;
      if ('F' in W) feed = W.F;
      const special = g.some(v => NOXY.has(Math.floor(v)) || (v >= 38 && v < 39));
      let move = null;
      if (('X' in W || 'Y' in W) && !special && mode >= 0) {
        const nx = 'X' in W ? (abs ? W.X : x + W.X) : x, ny = 'Y' in W ? (abs ? W.Y : y + W.Y) : y;
        move = { x0: x, y0: y, x1: nx, y1: ny, mode, torch, feed };
        x = nx; y = ny;
      }
      cb.line && cb.line(idx, { words, W, g, M, on, off, move, abs, inch, special, torchBefore: torch });
      if (on) { torch = true; cb.pierce && cb.pierce(x, y, inch); }
      if (off) torch = false;
    });
  }

  // Cut blocks: each torch-on stretch (M3..M5) with its line range and cut polyline (program units).
  function blocks(lines) {
    const B = []; let cur = null, prevEnd = -1, firstXY = -1;
    walk(lines, {
      line: (i, L) => {
        if (!L) return;
        if (firstXY < 0 && L.move) firstXY = i;
        if (L.on) cur = { start: prevEnd + 1, m3: i, pts: [], arcs: [] };
        const m = L.move;
        if (cur && m && m.torch) {
          if (!cur.pts.length) cur.pts.push([m.x0, m.y0]);
          if (m.mode === 2 || m.mode === 3) {
            const ctr = arcCenter(m.x0, m.y0, m.x1, m.y1, L.W, m.mode === 2);
            if (ctr) { for (const p of arcPoints(m.x0, m.y0, m.x1, m.y1, ctr[0], ctr[1], m.mode === 2, 24).pts) cur.pts.push(p); return; }
          }
          cur.pts.push([m.x1, m.y1]);
        }
        if (cur && L.off) { cur.end = i; B.push(cur); prevEnd = i; cur = null; }
      },
    });
    if (B.length) B[0].start = Math.max(0, Math.min(B[0].m3, firstXY >= 0 ? firstXY : B[0].m3));
    // containment: a block is a hole if an odd number of other blocks' outlines contain it
    const area = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a / 2); };
    const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [x1, y1] = poly[i], [x2, y2] = poly[j]; if ((y1 > pt[1]) !== (y2 > pt[1]) && pt[0] < (x2 - x1) * (pt[1] - y1) / (y2 - y1) + x1) c = !c; } return c; };
    const mid = p => p[Math.floor(p.length / 2)] || p[0];
    for (const b of B) b.A = area(b.pts);
    for (const b of B) {
      const probe = mid(b.pts);
      const cont = B.filter(o => o !== b && o.A > b.A && inside(probe, o.pts));
      b.depth = cont.length;
      b.ownerB = cont.length ? cont.reduce((x, y) => (y.A < x.A ? y : x)) : null;
    }
    let pid = 0;
    for (const b of B) if (b.depth % 2 === 0) b.pid = pid++;
    for (const b of B) if (b.depth % 2 === 1) b.pid = b.ownerB ? b.ownerB.pid : null;
    return B;
  }

  // Keep only the picked parts: header + their blocks + footer. Adds a safe-height rapid if the first block was dropped.
  // Langmuir FireControl programs start with a version code, e.g. (v1.6-af)
  const isFireControl = text => /^\s*\(v\d+(\.\d+)?-\w+\)/i.test(text);

  // Formats where Z zero isn't known until the first touch-off: FireControl, and the other tables' files from posts.js
  const marked = text => /^\s*[(;]\s*FORMAT \w+ - for /m.test(text.slice(0, 1500));
  const zUnknown = text => isFireControl(text) || marked(text) || zeroThenProbe(text);
  // The same files saved with comments off: Z is zeroed where the torch is, then probed, with no Z move before that
  const zeroThenProbe = text => {
    let zeroed = false;
    for (const l of text.split(/\r\n|\r|\n/)) {
      const c = l.replace(/\([^)]*\)|;.*/g, '').trim().toUpperCase();
      if (/^(G10 L20 P0|G92) Z0$/.test(c)) zeroed = true;
      else if (/^(G38\.\d|G31|G28\.1)\b/.test(c)) return zeroed;
      else if (/Z/.test(c) && !/^G53\b/.test(c) || /^M0?3\b/.test(c)) return false;
    }
    return false;
  };
  const note = (text, s) => (/^\s*;/.test(text) ? '; ' + s : '(' + s + ')');     // a file that starts with ; comments gets ; comments

  function keepParts(text, keep) {
    const lines = text.split(/\r\n|\r|\n/), B = blocks(lines), K = new Set(keep);
    const kept = B.filter(b => K.has(b.pid));
    if (!kept.length) throw new Error('The picked part is no longer there. Tap Show all.');
    let safeZ = null;
    walk(lines, { line: (i, L) => { if (L && L.g.includes(0) && !L.special && L.W.Z !== undefined && (safeZ === null || L.W.Z > safeZ)) safeZ = L.W.Z; } });
    const noZ = zUnknown(text); if (noZ) safeZ = null;      // Z zero isn't known until the first touch-off, so no Z move before that
    const out = lines.slice(0, B[0].start);
    if (kept[0] !== B[0] && safeZ !== null) out.push('G0 Z' + safeZ + ' (safe height - parts left out)');
    // the first M3 often carries the S word (M3 S1000) and later ones don't: carry it over if that block was dropped
    const s0 = (splitLine(lines[B[0].m3]).words.find(w => w.L === 'S') || {}).v;
    for (const b of kept) {
      const seg = lines.slice(b.start, b.end + 1);
      if (noZ && b === kept[0] && kept[0] !== B[0])      // drop the lift left over from the cut before it
        while (seg.length && !splitLine(seg[0]).words.some(w => w.L === 'X' || w.L === 'Y' || (w.L === 'M' && !marked(text)))) seg.shift();
      if (b === kept[0] && kept[0] !== B[0] && s0 !== undefined) {
        const k = b.m3 - b.start - (b.end + 1 - b.start - seg.length), w = splitLine(seg[k]).words;
        if (!w.some(x => x.L === 'S')) seg[k] = seg[k].replace(/M0*[34](?![\d.])/i, m => m + ' S' + s0);
      }
      out.push(...seg);
    }
    out.push(...lines.slice(B[B.length - 1].end + 1));
    return { text: out.join('\n'), kept: kept.map(b => B.indexOf(b)), total: B.length };
  }

  // Remove all Z motion: probing (G38.x), Z zeroing (G10 L20/G92 with Z), machine-Z moves (G53), and Z words.
  // The torch just turns on and off at the cut height the torch is already at.
  function stripZ(text) {
    const out = []; let removed = 0;
    for (const raw of text.split(/\r\n|\r|\n/)) {
      const sp = splitLine(raw);
      if (!sp.words.length) { out.push(raw); continue; }
      const g = sp.words.filter(w => w.L === 'G').map(w => w.v);
      const hasZ = sp.words.some(w => w.L === 'Z');
      if (g.some(v => v >= 38 && v < 39) || (hasZ && g.some(v => v === 53 || v === 10 || v === 92 || v === 28 || v === 30 || v === 31 || v === 28.1))) { removed++; continue; }
      if (sp.words.some(w => w.L === 'H' && w.v === 1)) { removed++; continue; }   // FireControl: height control on = Z motion
      if (!hasZ) { out.push(raw); continue; }
      const words = sp.words.filter(w => w.L !== 'Z');
      removed++;
      if (!words.some(w => w.L !== 'G' && w.L !== 'N')) continue;      // nothing left but the motion word
      out.push(words.map(w => w.raw.replace(/\s+/g, '')).join(' ') + (sp.cmt ? '  ' + sp.cmt.replace(/^;?\s*force position after probe and move to pierceheight/, '').trim() : '').replace(/\s+$/, ''));
    }
    const i = out.findIndex(l => l.trim());
    out.splice(i + 1, 0, note(text, 'Z moves removed by TDS Plasma app: no probing, no height moves - torch on/off only'));
    return { text: out.join('\n'), removed };
  }

  const fmt = (v, inch) => { const s = v.toFixed(inch ? 4 : 3).replace(/0+$/, '').replace(/\.$/, ''); return s === '-0' ? '0' : s; };

  // opts: scale, rotate (deg CCW), margin (mm), feed (mm/min, optional), pierce (s, optional), name
  function transform(text, opts) {
    const o = Object.assign({ scale: 1, rotate: 0, margin: 1 }, opts || {});
    let keptIdx = null;
    if (o.keep && o.keep.length) { const k = keepParts(text, o.keep); text = k.text; keptIdx = k.kept; }
    const lines = text.split(/\r\n|\r|\n/);
    const warn = [];
    const th = o.rotate * Math.PI / 180, c = Math.cos(th) * o.scale, s = Math.sin(th) * o.scale;
    const R = (px, py) => [c * px - s * py, s * px + c * py];
    // pass 1: bounds of the transformed cut path (+ pierce points), units, sanity
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, inchSeen = null, relSeen = false, cuts = 0, specialXY = 0;
    const grow = p => { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); };
    walk(lines, {
      line: (i, L) => {
        if (!L) return;
        if (inchSeen === null && L.g.some(v => v === 20 || v === 21 || v === 70 || v === 71)) inchSeen = L.inch;
        if (!L.abs && L.move) relSeen = true;
        if (L.special && ('X' in L.W || 'Y' in L.W)) specialXY++;
        const m = L.move; if (!m || !m.torch || m.mode === 0) return;
        cuts++;
        grow(R(m.x0, m.y0)); grow(R(m.x1, m.y1));
        if (m.mode === 2 || m.mode === 3) {
          const ctr = arcCenter(m.x0, m.y0, m.x1, m.y1, L.W, m.mode === 2);
          if (ctr) for (const p of arcPoints(m.x0, m.y0, m.x1, m.y1, ctr[0], ctr[1], m.mode === 2, 36).pts) grow(R(p[0], p[1]));
        }
      },
      pierce: (x, y) => grow(R(x, y)),
    });
    if (!cuts) throw new Error('No cutting moves found (nothing between torch on and torch off). Is this a plasma program?');
    if (relSeen) throw new Error('This program uses incremental moves (G91). Only absolute programs (G90) can be edited.');
    const inch = !!inchSeen, U = inch ? 25.4 : 1;
    if (specialXY) warn.push(`${specialXY} line(s) with machine or offset moves (G53/G28/G10/G92) were left unchanged.`);
    const mg = o.margin / U, tx = mg - minx, ty = mg - miny;
    const T = (px, py) => { const p = R(px, py); return [p[0] + tx, p[1] + ty]; };
    // pass 2: rewrite
    const out = [], feedOut = o.feed ? (inch ? o.feed / 25.4 : o.feed) : null;
    let feedChanged = 0, pierceChanged = 0;
    walk(lines, {
      line: (i, L) => {
        const raw = lines[i];
        if (!L) { out.push(raw); return; }
        const sp = splitLine(raw);
        let words = sp.words.map(w => ({ L: w.L, v: w.v }));
        const m = L.move;
        if (m) {
          const park = m.mode === 0 && Math.abs(m.x1) < 1e-9 && Math.abs(m.y1) < 1e-9 && !m.torch;
          const p = park ? [0, 0] : T(m.x1, m.y1);
          const setW = (Lt, v, after) => {
            const w = words.find(q => q.L === Lt);
            if (w) w.v = v;
            else { const k = words.findIndex(q => q.L === after); words.splice(k >= 0 ? k + 1 : words.length, 0, { L: Lt, v }); }
          };
          setW('X', p[0], 'G'); setW('Y', p[1], 'X');
          if (m.mode === 2 || m.mode === 3) {
            if ('I' in L.W || 'J' in L.W) {
              const ij = R(L.W.I || 0, L.W.J || 0);
              setW('I', ij[0], 'Y'); setW('J', ij[1], 'I');
            } else if ('R' in L.W) setW('R', L.W.R * o.scale, 'Y');
          }
        }
        if (feedOut && L.torchBefore && L.W.F !== undefined && L.g.every(v => v !== 0) && !L.M.includes(667)) {
          const w = words.find(q => q.L === 'F'); w.v = feedOut; feedChanged++;
        }
        if (o.pierce && L.g.includes(4)) { const w = words.find(q => q.L === 'P'); if (w) { w.v = o.pierce; pierceChanged++; } }
        // rebuild the code part only if something changed; keep comments where they were
        const changed = words.some((w, k) => !sp.words[k] || sp.words[k].L !== w.L || Math.abs(sp.words[k].v - w.v) > 1e-12) || words.length !== sp.words.length;
        if (!changed) { out.push(raw); return; }
        const code = words.map(w => w.L + (['G', 'M', 'N', 'T'].includes(w.L) ? String(w.v) : w.L === 'F' ? String(Math.round(w.v * (inch ? 100 : 1)) / (inch ? 100 : 1)) : fmt(w.v, inch && w.L !== 'P'))).join(' ');
        const cmt = sp.cmt ? (sp.cmt.startsWith(';') ? '  ' + sp.cmt : ' ' + sp.cmt) : '';
        out.push(code + cmt);
      },
    });
    // a cut move without F on the M3 line keeps the old modal feed: also replace F on the first G1 after a pierce
    if (feedOut && !feedChanged) warn.push('No cut feed (F on a G1 after torch on) was found to replace; the file\'s feeds were kept.');
    if (o.pierce && !pierceChanged) warn.push('No pierce delay (G4 P..) was found to replace.');
    if (o.scale !== 1) warn.push(`Scaled ${+(o.scale * 100).toFixed(2)}%: the kerf allowance already in this file was scaled too, so parts come out about ${Math.abs((o.scale - 1) * 0.55).toFixed(2)} mm per side ${o.scale > 1 ? 'big' : 'small'} (with a 1.1 mm kerf). Re-make it from the drawing if that matters.`);
    if ((o.scale !== 1 || o.rotate) && !isTorchmate(text.slice(0, 1500))) out.splice(out.findIndex(l => l.trim()) + 1, 0, isFireControl(text)
      || zUnknown(text) ? note(text, `Edited, scaled ${+(o.scale * 100).toFixed(2)} percent, rotated ${+o.rotate.toFixed(2)} deg`)
      : `(Edited by TDS Plasma app: scaled ${+(o.scale * 100).toFixed(2)}%, rotated ${+o.rotate.toFixed(2)} deg, re-zeroed)`);
    if (feedChanged && isFireControl(text)) {     // FireControl reads the top cut speed from the last line
      const k = out.findIndex(l => /^\s*\(PS[\d.]+\)\s*$/i.test(l));
      if (k >= 0) out[k] = `(PS${Math.max(1, Math.round(feedOut))})`;
    }
    const gcode = out.join('\n').replace(/\n*$/, '\n');
    const sim = simulate(gcode);
    if (o.limit) {
      if (sim.W > o.limit[0] + 0.01 || sim.H > o.limit[1] + 0.01) warn.push(`Layout is ${(sim.W / 25.4).toFixed(1)} x ${(sim.H / 25.4).toFixed(1)} in - bigger than the ${+(o.limit[0] / 25.4).toFixed(2)} x ${+(o.limit[1] / 25.4).toFixed(2)} in table.`);
    } else if (sim.W > 60 * 25.4 || sim.H > 60 * 25.4) warn.push(`Layout is ${(sim.W / 25.4).toFixed(1)} x ${(sim.H / 25.4).toFixed(1)} in - bigger than the 60 x 60 table.`);
    // parts in output coordinates (mm), for tap-to-pick
    const U2 = inch ? 25.4 : 1, B = blocks(gcode.split('\n'));
    const parts = B.filter(b => b.depth % 2 === 0).map(b => ({ pid: b.pid, p: b.pts.map(q => [q[0] * U2, q[1] * U2]) }));
    const holes = B.filter(b => b.depth % 2 === 1).length;
    return { gcode, sim, warnings: warn, inch, W: sim.W, H: sim.H, partW: sim.partW, partH: sim.partH, feedChanged, pierceChanged,
      parts, nParts: parts.length, nHoles: holes, keptIdx };
  }

  // Backplot in mm: cuts/rapids as segments, pierces, time, checks. Handles G2/G3 and G20.
  function simulate(gcode) {
    const lines = gcode.split('\n');
    const cuts = [], rapids = [], pierces = [], issues = [];
    let cut = 0, tc = 0, tr = 0, td = 0, minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    let feed = 0;
    const grow = (x, y) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); };
    walk(lines, {
      line: (i, L) => {
        if (!L) return;
        const U = L.inch ? 25.4 : 1;
        if (L.W.F !== undefined) feed = L.W.F * U;
        if (L.g.includes(4) && L.W.P !== undefined) td += L.W.P;
        const m = L.move; if (!m) return;
        const x0 = m.x0 * U, y0 = m.y0 * U, x1 = m.x1 * U, y1 = m.y1 * U, d = Math.hypot(x1 - x0, y1 - y0);
        if (m.mode === 0) {
          if (m.torch && d > 0) issues.push(`line ${i + 1}: rapid with torch ON`);
          if (d > 0) rapids.push([x0, y0, x1, y1]); tr += d / 8000 * 60; return;
        }
        if (!m.torch && d > 0) issues.push(`line ${i + 1}: feed move with torch OFF`);
        let segs = [[x0, y0, x1, y1]], len = d;
        if (m.mode === 2 || m.mode === 3) {
          const ctr = arcCenter(m.x0, m.y0, m.x1, m.y1, L.W, m.mode === 2);
          if (ctr) {
            const a = arcPoints(x0, y0, x1, y1, ctr[0] * U, ctr[1] * U, m.mode === 2);
            segs = []; let px = x0, py = y0;
            for (const p of a.pts) { segs.push([px, py, p[0], p[1]]); px = p[0]; py = p[1]; }
            len = a.len;
          }
        }
        if (m.torch) { for (const sg of segs) { cuts.push(sg); grow(sg[0], sg[1]); grow(sg[2], sg[3]); } cut += len; }
        tc += len / Math.max(feed, 1) * 60;
      },
      pierce: (x, y, inch) => { const U = inch ? 25.4 : 1; pierces.push([x * U, y * U]); grow(x * U, y * U); },
    });
    if (!isFinite(minx)) { minx = miny = 0; maxx = maxy = 1; }
    return { cuts, rapids, pierces, issues, cutIn: cut / 25.4, min: (tc + tr + td) / 60,
      W: Math.max(maxx, 1), H: Math.max(maxy, 1), partW: maxx - minx, partH: maxy - miny, minx, miny };
  }

  function looksLikeGcode(head) {
    const lines = head.split(/\r?\n/).slice(0, 80);
    const g = lines.filter(l => /^\s*(N\d+\s*)?[GM]\d/i.test(l) || /^\s*[XY][-+.\d]/i.test(l)).length;
    return g >= 3;
  }

  const api = { transform, simulate, looksLikeGcode, splitLine, blocks, keepParts, stripZ, isFireControl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TDSGcode = api;
})(typeof self !== 'undefined' ? self : this);
