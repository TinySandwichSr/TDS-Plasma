/* Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE. */
// Makes howto/*.mp4. Needs Node 22+, Google Chrome and ffmpeg.
// node tools/clips/make.js <built app.html> [clip names...]
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const app = path.resolve(process.argv[2]), only = process.argv.slice(3), out = path.resolve(__dirname, '../../howto'), FPS = 12, S = ms => new Promise(r => setTimeout(r, ms));
// App recordings. tap: move the dot and press. show: scroll it into view. wait: seconds. set: run without showing.
const LM = '[data-t=langmuir]', APP = {
  make: [['wait', .5], ['tap', LM], ['wait', .7], ['top'], ['tap', '#shapesBtn'], ['wait', .6], ['tap', '#shapeUse'], ['wait', .8], ['show', '#mats'], ['tap', '#mats [data-m="14ga"]'], ['wait', .6], ['top'], ['wait', 1.2]],
  save: [['set', LM], ['show', '#saveBtn'], ['wait', .7], ['tap', '#saveBtn'], ['wait', 2.2]],
  test: [['set', LM], ['show', '#testBtn'], ['wait', .6], ['tap', '#testBtn'], ['wait', .8], ['tap', '#testMats [data-m="14ga"]'], ['wait', .8], ['show', '#testSave'], ['tap', '#testSave'], ['wait', 1.8]],
  fix: [['set', LM], ['set', '#testBtn'], ['show', '#testPicks'], ['wait', 1], ['show', '[data-r=slow]'], ['tap', '[data-r=slow]'], ['wait', .6], ['show', '[data-do]'], ['wait', .7], ['tap', '[data-do]'], ['show', '#testFix'], ['wait', 2]],
};
(async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'clip')), port = 9351;
  const c = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
  let t; while (!t) { await S(200); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch {} }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let id = 0; const P = {}; ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { P[d.id](d.result || {}); delete P[d.id]; } };
  const s = (method, params = {}) => new Promise(r => { P[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const ev = async e => { const r = await s('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(e.slice(0, 80) + ' ' + r.exceptionDetails.exception.description); return r.result.value; };
  await s('Page.enable'); fs.mkdirSync(out, { recursive: true });
  async function rec(name, body) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fr')); let n = 0;
    const frame = async () => { const r = await s('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(dir, String(n++).padStart(4, '0') + '.png'), Buffer.from(r.data, 'base64')); };
    await body(frame);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'), '-vf', 'scale=720:540', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '28', '-preset', 'veryslow', '-movflags', '+faststart', path.join(out, name + '.mp4')]);
    console.log(name, (n / FPS).toFixed(1) + ' s', Math.round(fs.statSync(path.join(out, name + '.mp4')).size / 1024) + ' KB'); fs.rmSync(dir, { recursive: true });
  }
  const want = n => !only.length || only.includes(n);
  await s('Emulation.setDeviceMetricsOverride', { width: 720, height: 540, deviceScaleFactor: 1, mobile: false });
  await s('Page.navigate', { url: 'file://' + path.join(__dirname, 'scenes.html') }); await S(800);
  await ev(`Promise.all([600,700].map(w=>document.fonts.load(w+' 40px "Barlow Condensed"'))).then(()=>1)`);
  for (const [n, len] of Object.entries(await ev('LEN'))) if (want(n)) await rec(n, async f => { for (let i = 0; i < len * FPS; i++) { await ev(`draw('${n}',${i / FPS})`); await f(); } });
  await s('Emulation.setDeviceMetricsOverride', { width: 480, height: 360, deviceScaleFactor: 1.5, mobile: true });
  for (const [n, steps] of Object.entries(APP)) if (want(n)) {
    await s('Page.navigate', { url: 'file://' + app }); await S(900); await ev('localStorage.clear()'); await s('Page.reload'); await S(1200);
    await ev(`(()=>{const d=document.createElement('div');d.id='dot';d.style.cssText='position:fixed;z-index:99;width:34px;height:34px;margin:-17px;border-radius:50%;background:#ff4a2b99;border:3px solid #fff;box-shadow:0 1px 6px #0008;pointer-events:none;left:400px;top:330px';document.body.append(d);HTMLAnchorElement.prototype.click=function(){};
      window.q=s=>document.querySelector(s);window.box=e=>{let p=e.parentElement;while(p&&!(p.scrollHeight>p.clientHeight+4&&/auto|scroll/.test(getComputedStyle(p).overflowY)))p=p.parentElement;return p||document.scrollingElement};
      window.mid=s=>{const r=q(s).getBoundingClientRect();return[r.left+r.width/2,r.top+r.height/2]}})()`);
    await rec(n, async f => {
      let X = 400, Y = 330; const hold = async k => { for (let i = 0; i < k * FPS; i++) await f(); };
      const scroll = async (sel, toTop) => { const [a, b] = await ev(`(()=>{const e=q('${sel}'),p=window._p=${toTop ? 'document.scrollingElement' : 'box(e)'};const r=e.getBoundingClientRect();return[p.scrollTop,${toTop ? 0 : 'Math.max(0,Math.min(p.scrollHeight-p.clientHeight,p.scrollTop+r.top+Math.min(r.height,300)/2-190))'}]})()`); if (Math.abs(a - b) < 3) return; for (let i = 1; i <= 8; i++) { const k = i / 8; await ev(`_p.scrollTop=${a + (b - a) * k * k * (3 - 2 * k)}`); await f(); } };
      for (const [op, a] of steps) {
        if (op === 'wait') await hold(a); if (op === 'top') await scroll('body', true); if (op === 'show') await scroll(a);
        if (op === 'set') await ev(`q('${a}').click()`);
        if (op === 'tap') { const [x1, y1] = await ev(`mid('${a}')`); if (y1 < 20 || y1 > 345) await scroll(a); const [x2, y2] = await ev(`mid('${a}')`);
          for (let i = 1; i <= 6; i++) { const k = i / 6, e = k * k * (3 - 2 * k); await ev(`dot.style.left='${X + (x2 - X) * e}px';dot.style.top='${Y + (y2 - Y) * e}px'`); await f(); } X = x2; Y = y2;
          await ev(`dot.style.transform='scale(.7)'`); await f(); await ev(`q('${a}').click()`); await f(); await ev(`dot.style.transform=''`); await f(); }
      }
    });
  }
  ws.close(); c.kill();
})().catch(e => { console.error(e); process.exit(1); });
