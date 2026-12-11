const fs = require('fs'), path = require('path');
const E = require(path.resolve(process.argv[2]));
const [, , , dxf, refG, mat, extra] = process.argv;
const opts = Object.assign({ material: mat, name: path.basename(dxf, '.dxf'), drawing: path.basename(dxf) }, extra ? JSON.parse(extra) : {});
const r = E.convert(E.parseDXF(fs.readFileSync(dxf, 'utf8')), opts);
const a = r.gcode.split('\n').slice(1), b = fs.readFileSync(refG, 'utf8').split('\n').slice(1);
let diffs = 0, maxd = 0;
for (let i = 0; i < Math.max(a.length, b.length); i++) {
  if (a[i] === b[i]) continue;
  const na = (a[i] || '').match(/-?[\d.]+/g), nb = (b[i] || '').match(/-?[\d.]+/g);
  const sameShape = (a[i] || '').replace(/-?[\d.]+/g, '#') === (b[i] || '').replace(/-?[\d.]+/g, '#');
  if (sameShape && na && nb) { const d = Math.max(...na.map((v, j) => Math.abs(v - nb[j]))); maxd = Math.max(maxd, d); if (d <= 0.0011) continue; }
  if (diffs++ < 5) console.log(`  line ${i + 2}:\n    js: ${a[i]}\n    py: ${b[i]}`);
}
console.log(`${path.basename(dxf)}: ${a.length} vs ${b.length} lines, ${diffs} real diffs, max last-digit drift ${maxd.toFixed(4)} mm`);
console.log(E.report(r).split('\n').map(s => '  ' + s).join('\n'));
