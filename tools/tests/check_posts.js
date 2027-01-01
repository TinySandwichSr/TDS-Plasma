/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
// Checks every format in src/posts.js. node tools/tests/check_posts.js
const fs=require('fs'),path=require('path'),R=path.resolve(__dirname,'../..')+'/',D=R+'tools/tests/';
const E=require(R+'src/engine.js'),P=require(R+'src/posts.js'),G=require(R+'src/gcode.js');
let n=0,bad=0,picks=0;const fail=(...a)=>{bad++;if(bad<25)console.log('FAIL',...a)};
// Only codes each maker's documents or real files use.
const OK={grbl:/^(G90 G94 G17|G2[01]|G54|G10 L20 P0 Z\S+|G38\.2 Z-\S+ F\S+|G53 G0 Z\S+|M3 S1000|M5|M30|M2)$/,
 mach3:/^(G2[01]|G90 G94 G17 G40 G49 G80|G92 Z\S+|G31 Z-\S+ F\S+|G28\.1 Z0|G53 G0 Z\S+|M3|M5|M30|M2)$/,
 uccnc:/^(G2[01]|G90 G94 G17 G40 G49 G80|G92 Z\S+|G31 Z-\S+ F\S+|G53 G0 Z\S+|M3|M5|M205|M206|M30|M2)$/,
 plasmac:/^(G2[01] G40 G49 G64 P\S+ G80 G90 G92\.1 G94 G97|M52 P1|F#<_hal\[plasmac\.cut-feed-rate\]>|M3 \$0 S1|M5 \$0|M190 P-1|M2)$/,
 masso:/^(G21|G17|G90|G80|G94|T112 M6|G53 G0 Z\S+|G200 F\S+ P\S+ D\d+ C\S+ V0 A0 O0 S0|M3|M5|M667 F600|M666|M30)$/,
 arcdroid:/^(G2[01]|G90|M444 S[\d.]+ P[\d.]+|M3|M5)$/};
const MOVE=/^(G0 X-?[\d.]+ Y-?[\d.]+( Z-?[\d.]+)?|G0 Z-?[\d.]+|G1 Z-?[\d.]+ F[\d.]+|G1 X-?[\d.]+ Y-?[\d.]+( F[\d.]+)?|G4 P[\d.]+|)$/;
const setups={base:{},inch:{units:'in',offset:3},ms:{dwell:'ms',endDelay:.5},hand:{touch:'hand'},home:{homed:true},g28:{touch:'g28',offset:1.3},quiet:{comments:false,park:false,end:'M2'}};
const files=fs.readdirSync(D).filter(f=>f.endsWith('.dxf')&&f!=='big_mm.dxf');
for(const k of Object.keys(P.PRESETS))for(const [sn,setup] of Object.entries(setups))for(const f of files)for(const [z,thc] of [[true,true],[true,false],[false,true]]){
 const S=P.setup(k,setup),auto=P.PRESETS[k].auto,id=[k,sn,f,z,thc].join(' ');let r,t;
 const o={material:'14ga',closeGaps:.2,kerf:1.4,name:'pärt (1)',drawing:'x (2)!~?.dxf'},px=E.parseDXF(fs.readFileSync(D+f,'utf8'));
 r=E.convert(px,{...o,table:k,setup,z,thc,margin:S.margin});t=E.convert(px,{...o,margin:S.margin});n++;
 const L=r.gcode.trim().split('\n');
 if(r.sim.issues.length)fail(id,r.sim.issues[0]);
 if(Math.abs(t.sim.cutIn-r.sim.cutIn)>.03||t.sim.pierces.length!==r.sim.pierces.length||Math.abs(t.W-r.W)>.01)fail(id,'cuts differ from the TDS engine',t.sim.cutIn,r.sim.cutIn);
 const gs=G.simulate(r.gcode);if(Math.abs(gs.cutIn-r.sim.cutIn)>.05)fail(id,'second backplot',gs.cutIn,r.sim.cutIn);
 if(/[^\x20-\x7e\n]/.test(r.gcode)||/NaN|undefined|\d\.\d{5}/.test(r.gcode))fail(id,'bad text');
 let on=false,zk=S.touch==='hand',feedOk=k==='plasmac';
 for(const l of L){const c=/^[(;]/.test(l);if(c){if(/[()].*[()].*[()]/.test(l)||/[!~?]/.test(l))fail(id,'comment',l);if(!S.comments&&k!=='plasmac')fail(id,'comment left in');continue}
  if(!OK[k].test(l)&&!MOVE.test(l))fail(id,'line not allowed',l);
  if(/^(G38|G31|G28)/.test(l)){if(on)fail(id,'probe with torch on');zk=true}
  if(/^G0 Z|^G0 X.*Z/.test(l)&&!zk&&!auto)fail(id,'Z move before Z is known',l);
  if(/^M3\b/.test(l)){if(z&&!auto&&!zk)fail(id,'fired before touch-off');on=true}
  if(/^M5\b/.test(l))on=false;
  if(/^G1 X/.test(l)){if(!on)fail(id,'cut with torch off');if(/F/.test(l))feedOk=true;if(!feedOk)fail(id,'cut without a feed')}
  if(!z&&!auto&&/[Z]/.test(l))fail(id,'Z left in',l);
  if(auto&&k!=='masso'&&/Z/.test(l))fail(id,'Z on a self-height table',l)}
 if(on)fail(id,'torch left on');
 if(S.comments&&P.madeFor(r.gcode)!==k)fail(id,'format mark');
 // open the saved file again and keep one part: each part in turn for one cut setting, else the second part, turned
 const B=G.blocks(r.gcode.split('\n')),pid=[...new Set(B.map(b=>b.pid))];
 if(pid.length>1)for(const q of z&&thc?pid:[pid[1]]){const e=G.transform(r.gcode,{keep:[q],rotate:90,margin:6});let kz=S.touch==='hand';picks++;
  for(const l of e.gcode.split('\n')){if(/^(G38|G31|G28|G200)/.test(l))kz=true;if(/^G[01]\b.*Z/.test(l)&&!kz)fail(id,'edited file: Z move before touch-off, part '+q,l);if(/^M3\b/.test(l)&&z&&!auto&&!kz)fail(id,'edited file: fired before touch-off, part '+q)}}
}
console.log('format checks',n,'picked-part files',picks,'failed',bad);
// GRBL set up with the TDS table's own numbers must make the same cut, line for line, from touch-off to torch off
let g=0,gb=0;for(const f of files)for(const m of Object.keys(E.MATERIALS)){const px=E.parseDXF(fs.readFileSync(D+f,'utf8')),M=E.MATERIALS[m],o={material:m,closeGaps:.2,kerf:1.1,margin:1};
 const a=E.convert(px,o).gcode,b=E.convert(px,{...o,table:'grbl',setup:{offset:5,probeMax:15},feed:M.F,pierce:M.pierce,ph:M.ph,ch:M.ch,thc:false}).gcode;
 const core=s=>{let on=0;const out=[];for(let l of s.split('\n')){l=l.replace(/\s*;.*/,'').replace(/^M3 S1000$/,'M3').replace(/^(G4 P\d+)\.0$/,'$1');if(/^(G38|G10 L20 P0 Z-)/.test(l))on=1;if(on&&l&&l!=='G10 L20 P0 Z0'&&!l.startsWith('('))out.push(l.replace(/^(?=X)/,'G1 ').replace(/^(G1 X\S+ Y\S+) F\S+$/,'$1'));if(l==='M5')on=0}return out};
 const x=core(a),y=core(b);g++;if(!x.length||JSON.stringify(x)!==JSON.stringify(y)){gb++;const i=x.findIndex((v,j)=>v!==y[j]);console.log('GRBL differs',f,m,x[i],'|',y[i])}}
console.log('GRBL with TDS numbers vs TDS table',g,'different',gb);
process.exit(bad||gb?1:0);
