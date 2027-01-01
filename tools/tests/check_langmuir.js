/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
// Checks FireControl output, and that TDS output still matches an older build.
// node tools/tests/check_langmuir.js <old engine.js> <old gcode.js> [real FireControl .nc files...]
// With real files, every kind of line we write, and every kind of line-to-line step, must also appear in them.
const fs=require('fs'),path=require('path'),R=path.resolve(__dirname,'../..')+'/';
const N=require(R+'src/engine.js'),O=require(path.resolve(process.argv[2])),GN=require(R+'src/gcode.js'),GO=require(path.resolve(process.argv[3]));
const D=R+'tools/tests/';let n=0,bad=0;
for(const f of fs.readdirSync(D).filter(f=>f.endsWith('.dxf')))for(const m of Object.keys(O.MATERIALS))for(const x of [{},{copies:4,scale:1.3,rotate:30},{feed:1234,pierce:1,closeGaps:.2,sheetW:900}]){
 const o={material:m,name:'a',drawing:f,...x};const run=E=>{try{const r=E.convert(E.parseDXF(fs.readFileSync(D+f,'utf8')),o);return JSON.stringify([r.gcode,r.warnings,r.sim,r.W,r.H])}catch(e){return e.message}};
 n++;if(run(N)!==run(O)){bad++;console.log('DIFF',f,m)}}
for(const f of ['plate_in_ref.gcode','arcs_inch.nc'])for(const x of [{},{scale:2,rotate:20},{feed:900,pierce:2}]){const t=fs.readFileSync(D+f,'utf8');n++;if(JSON.stringify(GN.transform(t,x))!==JSON.stringify(GO.transform(t,x))||GN.stripZ(t).text!==GO.stripZ(t).text){bad++;console.log('DIFF',f)}}
console.log('TDS unchanged checks',n,'diffs',bad);
// FireControl
const chk=(r,z,thc)=>{const L=r.gcode.trim().split('\n'),e=[];
 if(L[0]!=='(v1.6-af)')e.push('first');if(!/^\(PS[\d.]+\)$/.test(L.at(-1)))e.push('last');
 if(L.some(l=>/G53|G54|G10|G21|S1000/.test(l)))e.push('grbl codes');if(/[^\x20-\x7e\n]/.test(r.gcode))e.push('ascii');
 if(L.some(l=>/\(.*[()].*\)/.test(l)))e.push('nested');if(/\d\.\d{5}/.test(r.gcode))e.push('decimals');
 const allow=/^(|\([^()!~?]{1,58}\)|G90 G94|G17|G20|H0|H1|G0 X\S+ Y\S+|G0 Z\S+( \((IHS Springback \+ Backlash|Pierce Height|Cut Height)\))?|G92 Z0\.|G38\.2 Z-5\. F100\.|G38\.4 Z0\.5 F20\.|M3|M5|M30|G4 P\S+|G1 X\S+ Y\S+( F\S+)?)$/;
 for(const l of L)if(!allow.test(l))e.push('line '+l);
 let on=false,h=false,probed=false,maxF=0;for(const l of L){if(l==='M30'&&on)e.push('end on');if(l==='M3'){if(z&&!probed)e.push('fire w/o probe');on=true}if(/^G38/.test(l)){probed=true;if(on)e.push('probe on')}
  if(l==='H1')h=true;if(l==='H0')h=false;if(/^M5/.test(l)){if(h)e.push('M5 with THC');on=false;probed=false}
  if(/^G0 X/.test(l)&&(on||h))e.push('rapid on');if(/^G1 X/.test(l)&&(!on||h!==thc))e.push('cut state');const f=/^G1 X.* F([\d.]+)/.exec(l);if(f)maxF=Math.max(maxF,+f[1]);
  const c=/X(\S+) Y(\S+)/.exec(l);if(c&&(+c[1]<.2499||+c[2]<.2499))e.push('inside margin')}
 if('(PS'+Math.round(maxF)+')'!==L.at(-1))e.push('PS '+maxF);if(!z&&L.some(l=>/^G\S* .*Z/.test(l)))e.push('Z');
 return [...new Set(e)]};
let c=0;for(const f of fs.readdirSync(D).filter(f=>f.endsWith('.dxf')&&f!=='big_mm.dxf'))for(const m of Object.keys(N.TABLES.langmuir.materials))for(const [z,thc] of [[true,true],[true,false],[false,true]]){
 const p=N.parseDXF(fs.readFileSync(D+f,'utf8'));let r;try{r=N.convert(p,{table:'langmuir',material:m,name:'pärt (1)',drawing:'x (2).dxf',z,thc,closeGaps:.2})}catch(e){console.log(f,e.message);break}
 const e=chk(r,z,z&&thc);c++;if(e.length||r.sim.issues.length)console.log(f,m,z,thc,e.slice(0,5),r.sim.issues.slice(0,2));
 // geometry vs TDS at the same kerf, and vs the independent backplot
 const t=N.convert(p,{material:'1/4',margin:6.35,kerf:.055*25.4,closeGaps:.2}),g=GN.simulate(r.gcode);
 if(Math.abs(t.sim.cutIn-r.sim.cutIn)>.02||Math.abs(g.cutIn-r.sim.cutIn)>.02||Math.abs(t.W-r.W)>.01||g.pierces.length!==t.sim.pierces.length)console.log('geom',f,t.sim.cutIn,r.sim.cutIn,g.cutIn);}
console.log('langmuir checks',c);
const shape=l=>l.trim().replace(/-?\d*\.\d*|(?<=[PF])\d+/g,'#').replace(/\s+/g,' ').replace(/^\((?!v).*/,'(comment)').replace(/PS#/,'PS');
const shapes=t=>t.split(/\r?\n/).map(shape).filter(x=>x&&x!=='(comment)');
const real=process.argv.slice(4).map(f=>fs.readFileSync(f,'utf8'));
if(real.length){const S=new Set(),P=new Set();for(const t of real){const a=shapes(t);a.forEach((x,i)=>{S.add(x.replace('G21','G20'));P.add((a[i-1]+' > '+x).replace('G21','G20'))})}
 for(const f of ['plate_in.dxf','nest_in.dxf'])for(const thc of [true,false]){const a=shapes(N.convert(N.parseDXF(fs.readFileSync(D+f,'utf8')),{table:'langmuir',thc}).gcode);
  const bad=new Set();a.forEach((x,i)=>{if(!S.has(x))bad.add(x);if(i&&!P.has(a[i-1]+' > '+x))bad.add(a[i-1]+' > '+x)});console.log('vs',real.length,'real files:',f,'THC',thc,a.length,'lines, unseen:',[...bad])}}
const r=N.convert(N.parseDXF(fs.readFileSync(D+'nest_in.dxf','utf8')),{table:'langmuir',material:'16ga'});
const t=GN.transform(r.gcode,{feed:80*25.4,keep:[1],rotate:90,margin:6.35});console.log('edit:',t.nParts,chk(t,true,true),t.gcode.trim().split('\n').at(-1));
{const bad=[];const nb=GN.transform(r.gcode,{}).nParts;for(let k=0;k<nb;k++){const L=GN.transform(r.gcode,{keep:[k],margin:6.35}).gcode.split('\n');const p=L.findIndex(l=>/^G38/.test(l));if(L.slice(0,p).some(l=>/^G0.*Z/.test(l)))bad.push(k)}console.log('picked parts',nb,'with a Z move before the first touch-off:',bad)}
const sz=GN.stripZ(r.gcode).text;console.log('strip leaves Z:',/^G\S* .*Z|^H1/m.test(sz));
