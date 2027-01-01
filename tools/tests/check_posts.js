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
 avid:/^(G2[01]|G53 G90 G91\.1 G40|G64|m2020 \((TARGET_TIP_VOLTS=\d+|HC_WORK_Z_ZEROED=1)\)|G31\.0 Z-100 F\S+|M300[0-3]|G04 P[\d.]+|G91 G00 Z(0\.5|0\.02)|G90|M6[23]P[34]|M30)$/,
 tormach:/^(G2[01]|G90 G94 G17 G40 G49 G80|G64 P0\.005 Q0\.005|G54|G43 H1|G30|M200|M20[789] P[\d.]+|G1[56]|M205|M30)$/,
 torchmate:/^(G7[01]|G90|M06 T1|M64|M65|M02)$/,
 torchmate4:/^(G2[01]|G90|M50|M51|M30)$/,
 wincnc:/^(G90|G2[02]|G40|M61|M62|M66)$/,
 arcdroid:/^(G2[01]|G90|M444 S[\d.]+ P[\d.]+|M3|M5)$/};
const ON={plasmac:/^M3 /,avid:/^M62P3$/,tormach:/^G16$/,torchmate:/^M64$/,torchmate4:/^(M50$|\(TORCH ON)/,wincnc:/^M61$/},OFF={avid:/^M63P3$/,tormach:/^M205$/,torchmate:/^M65$/,torchmate4:/^(M51$|\(TORCH OFF)/,wincnc:/^M62$/};
const MOVE=/^(G0?0 X-?[\d.]+ Y-?[\d.]+( Z-?[\d.]+)?|G0?0 Z-?[\d.]+|G0?1 Z-?[\d.]+ F[\d.]+|G0?1 X-?[\d.]+ Y-?[\d.]+( F[\d.]+)?|G4 P[\d.]+|)$/;
const setups={base:{},inch:{units:'in',offset:3},ms:{dwell:'ms',endDelay:.5},hand:{touch:'hand'},home:{homed:true},g28:{touch:'g28',offset:1.3},alt:{cutset:'app',fire:'m50',zero:'M3003',volts:'115',units:'mm'},quiet:{comments:false,park:false,end:'M2'}};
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
 let on=false,zk=S.touch==='hand',feedOk=!P.sends(S).feed||k==='plasmac';const isOn=ON[k]||/^M3\b/,isOff=OFF[k]||/^M5\b/,known=['plasmac','avid','tormach','torchmate','torchmate4','wincnc'].includes(k);
 for(const l of L){if(isOff.test(l))on=false;const c=/^[(;]/.test(l);if(c){if(isOn.test(l))on=true;if(/[()].*[()].*[()]/.test(l)||/[!~?]/.test(l))fail(id,'comment',l);if(!S.comments&&!known||k==='torchmate')fail(id,'comment left in');continue}
  if(!OK[k].test(l)&&!MOVE.test(l))fail(id,'line not allowed',l);
  if(/^(G38|G31|G28|G15)/.test(l)){if(on)fail(id,'probe with torch on');zk=true}
  if(/^G0?0 Z|^G0?0 X.*Z/.test(l)&&!zk&&(!auto||k==='avid'))fail(id,'Z move before Z is known',l);
  if(isOn.test(l)){if((z&&!auto||k==='avid'||k==='tormach')&&!zk)fail(id,'fired before touch-off');on=true;zk=zk&&k!=='tormach'}
  if(on&&/^G0?0 X/.test(l))fail(id,'travel with torch on');
  if(/^G0?1 X/.test(l)){if(!on)fail(id,'cut with torch off');if(/F/.test(l))feedOk=true;if(!feedOk)fail(id,'cut without a feed')}
  if(!z&&!auto&&/[Z]/.test(l))fail(id,'Z left in',l);
  if(auto&&!['masso','avid'].includes(k)&&/Z/.test(l))fail(id,'Z on a self-height table',l)}
 if(on)fail(id,'torch left on');
 if((S.comments||known)&&P.madeFor(r.gcode)!==k)fail(id,'format mark');
 // open the saved file again and keep one part: each part in turn for one cut setting, else the second part, turned
 const B=G.blocks(r.gcode.split('\n')),pid=[...new Set(B.map(b=>b.pid))];
 if(pid.length>1)for(const q of z&&thc?pid:[pid[1]]){const e=G.transform(r.gcode,{keep:[q],rotate:90,margin:6});let kz=S.touch==='hand';picks++;if(e.sim.issues.length||P.madeFor(e.gcode)!==P.madeFor(r.gcode)||k==='torchmate'&&/[(;]/.test(e.gcode))fail(id,'edited file',e.sim.issues[0]);
  for(const l of e.gcode.split('\n')){if(/^(G38|G31|G28|G200)/.test(l))kz=true;if(/^G0?[01]\b.*Z|^G91.*Z/.test(l)&&!kz)fail(id,'edited file: Z move before touch-off, part '+q,l);if(/^M3\b/.test(l)&&z&&!auto&&!kz)fail(id,'edited file: fired before touch-off, part '+q)}}
}
console.log('format checks',n,'picked-part files',picks,'failed',bad);
// GRBL set up with the TDS table's own numbers must make the same cut, line for line, from touch-off to torch off
let g=0,gb=0;for(const f of files)for(const m of Object.keys(E.MATERIALS)){const px=E.parseDXF(fs.readFileSync(D+f,'utf8')),M=E.MATERIALS[m],o={material:m,closeGaps:.2,kerf:1.1,margin:1};
 const a=E.convert(px,o).gcode,b=E.convert(px,{...o,table:'grbl',setup:{offset:5,probeMax:15},feed:M.F,pierce:M.pierce,ph:M.ph,ch:M.ch,thc:false}).gcode;
 const core=s=>{let on=0;const out=[];for(let l of s.split('\n')){l=l.replace(/\s*;.*/,'').replace(/^M3 S1000$/,'M3').replace(/^(G4 P\d+)\.0$/,'$1');if(/^(G38|G10 L20 P0 Z-)/.test(l))on=1;if(on&&l&&l!=='G10 L20 P0 Z0'&&!l.startsWith('('))out.push(l.replace(/^(?=X)/,'G1 ').replace(/^(G1 X\S+ Y\S+) F\S+$/,'$1'));if(l==='M5')on=0}return out};
 const x=core(a),y=core(b);g++;if(!x.length||JSON.stringify(x)!==JSON.stringify(y)){gb++;const i=x.findIndex((v,j)=>v!==y[j]);console.log('GRBL differs',f,m,x[i],'|',y[i])}}
console.log('GRBL with TDS numbers vs TDS table',g,'different',gb);
process.exit(bad||gb?1:0);
