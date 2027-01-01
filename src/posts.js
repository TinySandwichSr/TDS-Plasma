/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
/* Other tables: one G-code format per control software, with the settings an owner can change.
 * The TDS table and the Langmuir keep their own writers in engine.js and never come through here.
 * Setup values are kept in mm, mm/min and seconds, whatever units the G-code is written in.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- settings
  // t: len | speed | sec | num | pick | yes | code (one line) | lines. on: which formats show it (default: all).
  // only: shown when this returns true for the current setup.
  const zForm = ['grbl', 'mach3', 'uccnc'];
  const probing = p => ['g38', 'g31', 'g28'].includes(p.touch);
  const FIELDS = [
    { g: 'Touch-off and height', k: 'touch', t: 'pick', on: zForm, label: 'How it finds the sheet',
      pick: { g38: 'Probe (G38.2)', g31: 'Probe (G31)', g28: 'Floating head on the Z home switch (G28.1)', hand: 'No probe. I zero Z on the sheet by hand', custom: 'My own touch-off code' },
      allow: { grbl: ['g38', 'hand', 'custom'], mach3: ['g31', 'g28', 'hand', 'custom'], uccnc: ['g31', 'hand', 'custom'] } },
    { g: 'Touch-off and height', k: 'touchCode', t: 'lines', on: zForm, only: p => p.touch === 'custom', label: 'Touch-off code',
      hint: 'Must leave Z at 0 on top of the sheet. You can use {offset}, {pierce}, {speed} and {max}; the app fills them in.' },
    { g: 'Touch-off and height', k: 'offset', t: 'len', zero: true, on: zForm, only: p => probing(p) || p.touch === 'custom', label: 'Touch-off offset',
      hint: 'How far the torch keeps moving after the tip touches, before the switch trips. To measure: lay paper on the sheet, jog down slowly until the switch trips, zero Z, then jog up until the paper just slides out. That Z number is the offset.' },
    { g: 'Touch-off and height', k: 'probeF', t: 'speed', on: [...zForm, 'masso'], only: p => p.ctrl === 'masso' || probing(p) || p.touch === 'custom', label: 'Touch-off speed', hint: 'Measure the offset again if you change this.' },
    { g: 'Touch-off and height', k: 'probeMax', t: 'len', on: zForm, only: p => ['g38', 'g31', 'custom'].includes(p.touch), label: 'Longest touch-off move', hint: 'The probe gives up after this far. Start with the torch closer to the sheet than this.' },
    { g: 'Touch-off and height', k: 'lift', t: 'len', on: [...zForm, 'masso'], label: 'Lift between cuts' },
    { g: 'Touch-off and height', k: 'homed', t: 'yes', on: [...zForm, 'masso'], label: 'Raise Z to the top at the start and end', hint: 'Only if the table homes its Z axis every time it is turned on. Without homing, Z could go anywhere.' },
    { g: 'Touch-off and height', k: 'safeZ', t: 'len', zero: true, neg: true, on: [...zForm, 'masso'], only: p => p.homed, label: 'Top position (machine Z)' },
    { g: 'Torch', k: 'on', t: 'code', on: zForm, label: 'Torch on code' },
    { g: 'Torch', k: 'off', t: 'code', on: zForm, label: 'Torch off code' },
    { g: 'Torch', k: 'dwell', t: 'pick', on: zForm, label: 'Pierce delay is written in', pick: { s: 'Seconds', ms: 'Milliseconds' },
      hint: 'Must match the control software. If it is wrong, the torch either moves right away or sits there burning. Check it in the dry run.' },
    { g: 'Torch', k: 'endDelay', t: 'sec', zero: true, label: 'Wait after torch off', on: [...zForm, 'plasmac', 'arcdroid'] },
    { g: 'Torch', k: 'over', t: 'len', zero: true, label: 'Overlap at the end of a cut' },
    { g: 'Torch height control (THC)', k: 'thcOn', t: 'code', on: [...zForm, 'masso'], label: 'THC on code', hint: 'Leave blank if the THC box works by itself, or there is none.' },
    { g: 'Torch height control (THC)', k: 'thcOff', t: 'code', on: [...zForm, 'masso'], label: 'THC off code' },
    { g: 'Torch height control (THC)', k: 'g200', t: 'code', on: ['masso'], label: 'Extra G200 settings', hint: 'V = arc volts (0 = automatic), A = anti-dive, O = 0 touch switch or 1 ohmic, S = 1 stops after each pierce.' },
    { g: 'File', k: 'units', t: 'pick', on: [...zForm, 'plasmac', 'arcdroid'], label: 'Units', pick: { mm: 'Millimetres (G21)', in: 'Inches (G20)' } },
    { g: 'File', k: 'margin', t: 'len', zero: true, label: 'Space between zero and the first cut', hint: 'Keeps the touch-off on the metal when zero is at the corner of the sheet.' },
    { g: 'File', k: 'park', t: 'yes', label: 'Go back to X0 Y0 at the end' },
    { g: 'File', k: 'end', t: 'pick', on: zForm, label: 'Last line', pick: { M30: 'M30', M2: 'M2' } },
    { g: 'File', k: 'ext', t: 'pick', label: 'File type', pick: { gcode: '.gcode', nc: '.nc', tap: '.tap', ngc: '.ngc', txt: '.txt' } },
    { g: 'File', k: 'comments', t: 'yes', on: [...zForm, 'masso', 'arcdroid'], label: 'Put notes in the file', hint: 'Turn off if the control software trips on comments.' },
    { g: 'File', k: 'start', t: 'lines', label: 'Extra lines at the start' },
    { g: 'File', k: 'finish', t: 'lines', label: 'Extra lines at the end' },
  ];

  const base = { units: 'mm', touch: 'g38', touchCode: '', offset: 5, probeF: 100, probeMax: 50, lift: 5, homed: false, safeZ: -10, on: 'M3', off: 'M5', dwell: 's',
    endDelay: 0, over: 1, thcOn: '', thcOff: '', g200: '', margin: 6.35, park: true, end: 'M30', ext: 'nc', comments: true, start: '', finish: '' };
  const PRESETS = {
    grbl: { label: 'GRBL', sub: 'OpenBuilds, other GRBL', soft: 'the GRBL sender', w: 48, h: 48, p: { on: 'M3 S1000', ext: 'gcode' },
      note: 'Same cutting code as the TDS table, with the parts that belong to that one table opened up.' },
    mach3: { label: 'Mach3', sub: 'many older and custom tables', soft: 'Mach3', w: 48, h: 48, p: { units: 'in', touch: 'g31', offset: 1.5, lift: 10, ext: 'tap' },
      note: 'Matches SheetCAM files that ran on a Mach3 table. Tables with a floating head often need the home switch touch-off instead of G31.' },
    uccnc: { label: 'UCCNC', sub: 'CNCdrive controllers', soft: 'UCCNC', w: 48, h: 48, p: { units: 'in', touch: 'g31', offset: 1.5, lift: 10, thcOn: 'M205', thcOff: 'M206' },
      note: 'Built from two UCCNC plasma post-processors. If the table has its own touch-off macro (M31 or M1031 on some), put it under My own touch-off code.' },
    plasmac: { label: 'LinuxCNC', sub: 'QtPlasmaC', soft: 'QtPlasmaC', w: 48, h: 48, auto: true, p: { units: 'in', ext: 'ngc' },
      note: 'From the QtPlasmaC manual. QtPlasmaC does the touch-off, pierce and heights itself. The app sends it the numbers for this metal at the top of the file.' },
    masso: { label: 'MASSO', sub: 'G3 or Touch, plasma', soft: 'MASSO', w: 48, h: 48, auto: true, p: { probeF: 200, lift: 15, homed: true, safeZ: 0, thcOn: 'M667 F600', thcOff: 'M666', g200: 'V0 A0 O0 S0' },
      note: 'From the MASSO manual, software version 5 or newer. MASSO does the touch-off, pierce and heights itself. Set the touch-off offset on the MASSO.' },
    arcdroid: { label: 'ArcDroid', sub: 'robot arm cutter', soft: 'the ArcDroid', w: 24, h: 24, auto: true, p: { ext: 'gcode', endDelay: 0.3, park: false },
      note: 'From the ArcDroid manual. Set Clear Z, Pierce Z and Cut Z on its Tune page, and set its Kerf to 0 because the app already allows for it.' },
  };

  const oneLine = s => String(s == null ? '' : s).replace(/[^\x20-\x7e]/g, ' ').trim();
  const many = s => String(s || '').split(/\r?\n/).map(oneLine).filter(Boolean);
  function setup(ctrl, saved) {
    const P = Object.assign({}, base, PRESETS[ctrl].p), s = saved || {};
    for (const f of FIELDS) {
      if (!(f.k in s) || (f.on && !f.on.includes(ctrl))) continue;
      const v = s[f.k];
      if (['len', 'speed', 'sec'].includes(f.t)) { if (typeof v === 'number' && isFinite(v) && (v > 0 || (f.zero && v === 0) || f.neg)) P[f.k] = v; }
      else if (f.t === 'yes') P[f.k] = !!v;
      else if (f.t === 'pick') { if (f.pick[v] && (!f.allow || f.allow[ctrl].includes(v))) P[f.k] = v; }
      else P[f.k] = f.t === 'code' ? oneLine(v) : many(v).join('\n');
    }
    if (!P.on) P.on = base.on;            // a blank torch code would leave the torch on, or never light it
    if (!P.off) P.off = base.off;
    P.ctrl = ctrl;
    return P;
  }
  const fieldsFor = P => FIELDS.filter(f => (!f.on || f.on.includes(P.ctrl)) && (!f.only || f.only(P)));

  // ---------------------------------------------------------------- writer
  function write(ctx) {
    const { o, M, W, H, order, sh, nest, nParts, nHoles } = ctx, P = setup(o.table, o.setup), C = P.ctrl, warn = [];
    const inch = P.units === 'in', U = inch ? 25.4 : 1;
    const num = (mm, d) => { const s = (mm / U).toFixed(d == null ? (inch ? 4 : 3) : d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''); return s === '-0' ? '0' : s; };
    const txt = s => String(s).replace(/[^A-Za-z0-9 ._\/-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    const feed = mm => num(mm, inch ? 1 : 0), F = feed(M.F), sec = s => String(+(+s).toFixed(3));
    const dwell = s => 'G4 P' + (P.dwell === 'ms' ? Math.round(s * 1000) : sec(s));
    const auto = !!PRESETS[C].auto, z = auto || o.z !== false, thc = z && !!o.thc;
    const g = [], cm = s => { if (P.comments || C === 'plasmac') g.push(C === 'arcdroid' ? '; ' + s : '(' + s + ')'); };
    cm('TDS Plasma app, copyright 2026 Mike Edwards');
    cm('FORMAT ' + C + ' - for ' + PRESETS[C].label + ' only');
    cm('Drawing ' + txt(o.drawing)); cm('Program ' + txt(o.name));
    cm('Material ' + txt(M.note) + (M.amps ? ' about ' + M.amps + ' amps' : ''));
    cm('Sheet needed ' + ((W + o.margin) / 25.4).toFixed(2) + ' x ' + ((H + o.margin) / 25.4).toFixed(2) + ' in');
    cm(nParts + ' parts ' + nHoles + ' holes - holes cut first' + (nest ? ' - nested' : ''));
    cm('Kerf ' + (o.kerf / 25.4).toFixed(3) + ' in already in the path');
    if (!z) cm('Z OFF - no touch-off and no height moves');
    if (!M.ok) cm('Feed is a starting point - not confirmed');

    // start of the program
    const unitCode = inch ? 'G20' : 'G21';
    if (C === 'grbl') g.push('G90 G94 G17', unitCode, 'G54');
    else if (C === 'mach3' || C === 'uccnc') g.push(unitCode, 'G90 G94 G17 G40 G49 G80');
    else if (C === 'plasmac') g.push(`${unitCode} G40 G49 G64 P${inch ? '0.004' : '0.1'} G80 G90 G92.1 G94 G97`, 'M52 P1');
    else if (C === 'masso') g.push('G21', 'G17', 'G90', 'G80', 'G94', 'T112 M6');
    else g.push(unitCode, 'G90');
    g.push(...many(P.start));
    const usesG53 = z && P.homed && C !== 'plasmac' && C !== 'arcdroid';
    if (usesG53) g.push('G53 G0 Z' + num(P.safeZ));
    if (C === 'plasmac') g.push(`(o=0, na=${txt(M.note)}, ph=${num(M.ph)}, pd=${sec(M.pierce)}, ch=${num(M.ch)}, fr=${F}, kw=${num(o.kerf)}, th=${thc ? 1 : 0}${M.amps ? ', ca=' + M.amps : ''}, pe=${sec(P.endDelay)})`, 'F#<_hal[plasmac.cut-feed-rate]>');
    if (C === 'masso') g.push(`G200 F${feed(P.probeF)} P${num(M.ph)} D${Math.round(M.pierce * 1000)} C${num(M.ch)}${P.g200 ? ' ' + P.g200 : ''}`);
    if (C === 'arcdroid') g.push(`M444 S${M.pierce.toFixed(3)} P${(+P.endDelay).toFixed(3)}`);
    // Z is known here only when the owner zeroed it on the sheet by hand
    if (z && !auto && P.touch === 'hand') g.push('G0 Z' + num(P.lift));

    const on = C === 'plasmac' ? 'M3 $0 S1' : auto ? 'M3' : P.on, off = C === 'plasmac' ? 'M5 $0' : auto ? 'M5' : P.off;
    const setZ = mm => (C === 'grbl' ? 'G10 L20 P0 Z' : 'G92 Z') + num(mm);
    for (const c of order) {
      const p = sh(c.pierce), at = `X${num(p[0])} Y${num(p[1])}`;
      if (P.comments) g.push('');
      g.push('G0 ' + at);
      if (z && !auto) {
        // zero Z right where the torch is, then probe down a set distance from there: works before Z has ever been set
        if (P.touch === 'g38') g.push(setZ(0), `G38.2 Z${num(-P.probeMax)} F${feed(P.probeF)}`, setZ(-P.offset));
        else if (P.touch === 'g31') g.push(setZ(0), `G31 Z${num(-P.probeMax)} F${feed(P.probeF)}`, setZ(-P.offset));
        else if (P.touch === 'g28') g.push(setZ(0), 'G28.1 Z0', setZ(-P.offset));
        else if (P.touch === 'custom') g.push(...many(P.touchCode).map(l => l.replace(/\{offset\}/gi, num(P.offset)).replace(/\{pierce\}/gi, num(M.ph)).replace(/\{speed\}/gi, feed(P.probeF)).replace(/\{max\}/gi, num(P.probeMax))));
        g.push(C === 'grbl' ? `G0 ${at} Z${num(M.ph)}` : 'G0 Z' + num(M.ph));     // GRBL forgets its position after a probe, so X and Y are given again
      }
      g.push(on);
      if (!auto) g.push(dwell(M.pierce));
      if (z && !auto) g.push(`G1 Z${num(M.ch)} F${F}`);
      if (thc && C !== 'plasmac' && C !== 'arcdroid') g.push(...many(P.thcOn));
      let last = null, first = true;
      for (const q0 of [c.start, ...c.seq, c.over]) {
        const q = sh(q0), xy = `X${num(q[0])} Y${num(q[1])}`;
        if (xy !== last) { g.push(`G1 ${xy}${first && C !== 'plasmac' ? ' F' + F : ''}`); first = false; }
        last = xy;
      }
      if (thc && C !== 'plasmac' && C !== 'arcdroid') g.push(...many(P.thcOff));
      g.push(off);
      if (!auto && P.endDelay > 0) g.push(dwell(P.endDelay));
      if (z && (!auto || C === 'masso')) g.push('G0 Z' + num(P.lift));
    }
    if (P.comments) g.push('');
    g.push(...many(P.finish));
    if (usesG53) g.push('G53 G0 Z' + num(P.safeZ));
    if (P.park) g.push('G0 X0 Y0');
    if (C === 'plasmac') g.push('M190 P-1', 'M2');
    else if (C !== 'arcdroid') g.push(P.end);          // M30 isn't on the ArcDroid's list of codes

    if (!auto && z && P.touch === 'custom' && !many(P.touchCode).length) warn.push('NOT READY: there is no touch-off code yet. Add it in Table setup.');
    if (!auto && z && ['g38', 'g31', 'g28'].includes(P.touch) && !(o.setup && typeof o.setup.offset === 'number')) warn.push(`NOT READY: the touch-off offset is still our guess (${num(P.offset)} ${inch ? 'in' : 'mm'}). Measure yours and enter it in Table setup, or the torch will cut too high or drag.`);
    if (!auto && z && P.lift <= M.ch) warn.push('Lift between cuts should be higher than the cut height. Check Table setup.');
    if (!auto && P.dwell === 'ms') warn.push('Pierce delay is written in milliseconds. Make sure the control software is set the same way.');
    if (C === 'arcdroid' && g.length > 3400) warn.push(`This file is ${g.length} lines. The ArcDroid manual says it holds about 3500. Cut fewer parts at a time.`);
    return { gcode: g.join('\n') + '\n', warn, simText: simText(g, P, { on, off, F }), U };
  }

  // Put any format into the plain codes the backplot reads, line for line, so its line numbers still match the file.
  function simText(lines, P, c) {
    let feedDone = P.ctrl !== 'plasmac', lit = false;
    return lines.map(l => {
      if (l === c.on) { lit = true; return 'M3'; }
      if (l === c.off) { lit = false; return 'M5'; }
      const d = /^G4 P([\d.]+)$/.exec(l); if (d) return 'G4 P' + (P.dwell === 'ms' ? d[1] / 1000 : d[1]);
      if (/^G[01] [XYZ]/.test(l)) { if (lit && !feedDone) { feedDone = true; return l + ' F' + c.F; } return l; }
      return '';
    }).join('\n');
  }

  // Which of these formats a saved file was made for, or ''
  const madeFor = text => { const m = /^\s*[(;]\s*FORMAT (\w+) - for /m.exec(String(text).slice(0, 1500)); return m && PRESETS[m[1]] ? m[1] : ''; };

  // Adds the tables to the engine. Speeds start from the same cutter chart as the Langmuir; every one is a starting point.
  function install(E) {
    for (const [k, d] of Object.entries(PRESETS)) E.TABLES[k] = { label: d.label, materials: E.TABLES.langmuir.materials, kerf: E.TABLES.langmuir.kerf, margin: base.margin, w: d.w * 25.4, h: d.h * 25.4, write };
    return api;
  }

  const api = { PRESETS, FIELDS, setup, fieldsFor, write, madeFor, install };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; install(require('./engine.js')); }
  else { root.TDSPosts = api; install(root.TDSPlasma); }
})(typeof self !== 'undefined' ? self : this);
