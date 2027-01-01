/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
/* Words and rules for the Test cut screen and the How to page. Short and plain on purpose. */
(function (root) {
  'use strict';
  const posts = () => (root.TDSPosts || {}).PRESETS || {};
  const ctl = t => (t === 'langmuir' ? 'FireControl' : posts()[t] ? posts()[t].soft : 'OpenBuilds CONTROL');

  function testSteps(table, amps) {
    const lm = table === 'langmuir';
    return [
      'Find a clean, flat spot about 4 x 4 in, with no old cuts in it.',
      'Clamp the ground to the sheet itself, on bare metal.',
      amps ? `Set the cutter to about ${amps} amps.` : 'Set the cutter amps for this metal.',
      `Open the test file in ${ctl(table)}.`,
      'Raise the torch clear of the sheet.',
      lm ? 'Move the torch to the lower left of the clean spot and zero X and Y.' : 'Move the torch about 1/4 in inside the lower left of the clean spot and zero X and Y.',
      ...(lm ? ['Turn THC off in FireControl, if the table has it.'] : []),
      'Turn the cutter power off and run it once. It still touches the metal, so watch it.',
      'Put on your shade and gloves, and clear anything that burns. Turn the cutter on and cut it.',
    ];
  }

  // What the cut looked like, and what to do. Slag signs and 'too fast / too slow' follow Hypertherm's cut quality guide.
  const results = [
    { id: 'good', t: 'It cut good', s: 'Clean edge, dropped out, right size' },
    { id: 'start', t: "The start didn't cut through", s: 'The rest of the line is fine', pierce: true, check: ['Ground clamp on bare metal, on the sheet'] },
    { id: 'through', t: "It didn't cut through", s: 'Most of the line, or sparks blowing back up', feed: 0.9, check: ['Ground clamp on bare metal, on the sheet', 'Amps are set for this metal', 'Tip and electrode are not worn', 'Air is dry and holds pressure while it cuts'] },
    { id: 'slow', t: 'Thick, bubbly slag underneath', s: 'Knocks off easily. It moved too slow', feed: 1.1 },
    { id: 'fast', t: 'Thin, hard slag underneath', s: 'Hard to chip off. It moved too fast', feed: 0.9, check: ['Tip is not worn. A worn tip does this too'] },
    { id: 'size', t: 'Wrong size', s: 'Cut clean, but the square or hole measures off', size: true },
    { id: 'nofire', t: "The torch didn't fire", s: 'Or it quit partway', check: ['Ground clamp on bare metal, on the sheet', 'Cutter is on, with air, and no warning light', 'The torch cable from the table to the cutter is plugged in', 'Tip, electrode and cup are on tight', 'Torch height control is off for the test'] },
    { id: 'probe', t: 'The torch hit or missed the metal', s: 'Pushed the sheet down, or cut way too high', check: ['There is flat metal under the whole test square', 'The torch slides freely in its holder', 'The sheet is held down and not springy', 'The Z probe wire is connected'] },
  ];

  // Work out the real kerf from the two measured sizes (inches). A wider real kerf makes the square small and the hole big.
  function kerfFrom(sq, hole, kerf, sq0, hole0) {
    if (Math.abs(sq - sq0) > 0.25 || Math.abs(hole - hole0) > 0.25) return { err: 'Those sizes are more than 1/4 in off. Check the numbers, and check that the table moves the right distance.' };
    const a = kerf + (sq0 - sq), b = kerf + (hole - hole0), k = (a + b) / 2;
    if (Math.abs(a - b) > 0.04) return { err: 'The square and the hole do not agree, so this is not just kerf. Measure again. If it is the same, look for a loose belt or a table that is out of square.' };
    if (k < 0.02 || k > 0.13) return { err: 'That works out to a kerf of ' + k.toFixed(3) + ' in, which is not normal. Measure again and check the tip.' };
    return { kerf: k };
  }

  function page(table) {
    const lm = table === 'langmuir';
    return [
      { h: 'Make a cut file', clips: [
        { c: 'make', t: 'Turn a drawing into a cut file', steps: ['Pick your table.', 'Tap Open file and choose a DXF, SVG or STL. Or tap Shapes.', 'Pick the metal.', 'Check the size and the preview. Red is the cut.'] },
        { c: 'save', t: 'Save it or send it', steps: ['Tap Save to put the file on this phone or computer.', 'Or tap Email to send it to the shop computer.', lm ? 'Langmuir files end in _langmuir.nc.' : posts()[table] ? `${posts()[table].label} files have _${table} in the name.` : 'TDS table files end in .gcode.'] },
      ] },
      { h: 'Run a test cut first', clips: [
        { c: 'test', t: 'Let the app make the test', steps: ['Tap Test cut.', 'Pick the metal on the table.', 'Tap Save test file.'] },
        { c: 'metal', t: 'Get the metal ready', steps: ['Use a clean, flat spot with no old cuts.', 'Clamp the ground to the sheet, on bare metal.', 'Keep metal under the whole part.'] },
        { c: 'zero', t: 'Set zero', steps: ['Raise the torch clear of the sheet.', lm ? 'Move it to the lower left corner of the clean spot.' : 'Move it about 1/4 in inside the lower left corner.', `Zero X and Y in ${ctl(table)}.`] },
        { c: 'dry', t: 'Dry run with the cutter off', steps: ['Turn the cutter power off.', `Run the file in ${ctl(table)}.`, 'The torch still touches the metal at each start. Make sure it stays on the sheet.'] },
        { c: 'pierce', t: 'What a good start looks like', steps: ['The torch touches the metal, then backs up.', 'It fires and waits while it burns through.', 'It drops to cut height and moves.'] },
      ] },
      { h: 'Fix a bad cut', clips: [
        { c: 'slag', t: 'Read the slag', steps: ['Thick and bubbly, knocks off easily: too slow.', 'Thin and hard to chip off: too fast.', 'Clean bottom edge: leave it alone.'] },
        { c: 'fix', t: 'Let the app fix the settings', steps: ['Tap Test cut and go to How did it cut?', 'Pick what you see.', 'Use the new setting, then save and cut the test again.', 'When it cuts good, tap Mark it good.'] },
      ] },
    ];
  }

  const api = { testSteps, results, kerfFrom, page };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TDSHowTo = api;
})(typeof self !== 'undefined' ? self : this);
