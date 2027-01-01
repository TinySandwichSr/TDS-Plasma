import sys, os, json, hashlib
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
mode = sys.argv[3] if len(sys.argv) > 3 else ''
tables = mode == 'tables'                 # public test page for every table: also keeps its settings apart from the live app's
beta = mode == 'beta' or tables           # test page in a subfolder: own name, own offline cache
NAME, PRE = ('TDS Plasma TEST', 'tds-tables-' if tables else 'tds-test-') if beta else ('TDS Plasma', 'tds-plasma-')
h = open(src).read()
if tables:      # same web address as the live app, so without this a setting changed here would change there too
    h = h.replace('localStorage.', 'TDS_LS.')
if beta:
    h = h.replace('<title>TDS Plasma</title>', '<title>TDS Plasma TEST</title><script>' + ("window.TDS_BETA='tables';window.TDS_LS={getItem:k=>localStorage.getItem('tables.'+k),setItem:(k,v)=>localStorage.setItem('tables.'+k,v),removeItem:k=>localStorage.removeItem('tables.'+k)}" if tables else 'window.TDS_BETA=1') + '</script><meta name="robots" content="noindex">', 1).replace('<h1>TDS Plasma</h1>', '<h1>TDS Plasma TEST</h1>', 1)
head = '''<link rel="manifest" href="manifest.json">
<link rel="apple-touch-icon" href="icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="%s">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
''' % NAME
h = h.replace('<style>', head + '<style>', 1)
reg = "<script>if('serviceWorker' in navigator&&location.protocol==='https:'){navigator.serviceWorker.register('sw.js').catch(()=>{})}</script>\n</body>"
h = h.replace('</body>', reg, 1)
open(os.path.join(out, 'index.html'), 'w').write(h)
def icon(n):
    im = Image.new('RGB', (n, n), '#1b2226'); d = ImageDraw.Draw(im); s = n / 100
    for i in range(1, 10): d.line([(i*10*s, 0), (i*10*s, n)], fill='#232c31', width=max(1, int(s)))
    d.rounded_rectangle([18*s, 28*s, 82*s, 72*s], radius=9*s, fill='#3a454b', outline='#ff4a2b', width=max(2, int(3*s)))
    d.ellipse([40*s, 40*s, 60*s, 60*s], fill='#1b2226', outline='#ff4a2b', width=max(2, int(3*s)))
    d.line([(46*s, 46*s), (54*s, 54*s)], fill='white', width=max(1, int(2*s))); d.line([(54*s, 46*s), (46*s, 54*s)], fill='white', width=max(1, int(2*s)))
    im.save(os.path.join(out, f'icon-{n}.png'))
for n in (180, 192, 512): icon(n)
json.dump({"name": NAME, "short_name": NAME, "start_url": "./", "scope": "./", "display": "standalone",
  "background_color": "#1b2226", "theme_color": "#1b2226", "description": "DXF to plasma G-code for the TDS Fab table",
  "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}],
  "file_handlers": [{"action": "./", "accept": {"application/dxf": [".dxf"]}}]}, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
clips = sorted('howto/' + f for f in os.listdir(os.path.join(out, 'howto')) if f.endswith('.mp4')) if os.path.isdir(os.path.join(out, 'howto')) else []
hv = hashlib.sha1(h.encode())
for f in clips: hv.update(open(os.path.join(out, f), 'rb').read())
ver = hv.hexdigest()[:10]
open(os.path.join(out, 'sw.js'), 'w').write(f'''const C='{PRE}{ver}', F=['./','index.html','manifest.json','icon-180.png','icon-192.png','icon-512.png'], V={json.dumps(clips)};
self.addEventListener('install',e=>{{e.waitUntil(caches.open(C).then(c=>c.addAll(F).then(()=>Promise.all(V.map(v=>c.add(v).catch(()=>{{}}))))).then(()=>self.skipWaiting()))}});
self.addEventListener('activate',e=>{{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x.startsWith('{PRE}')).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))}});
self.addEventListener('fetch',e=>{{if(e.request.method!=='GET')return;e.respondWith(fetch(e.request).then(r=>{{if(r.ok&&new URL(e.request.url).origin===location.origin){{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c))}}return r}}).catch(()=>caches.match(e.request,{{ignoreSearch:true}}).then(r=>r||caches.match('index.html'))))}});
''')
print(os.listdir(out))
