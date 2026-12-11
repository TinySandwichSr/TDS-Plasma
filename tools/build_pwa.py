import sys, os, json, hashlib
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
h = open(src).read()
head = '''<link rel="manifest" href="manifest.json">
<link rel="apple-touch-icon" href="icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="TDS Plasma">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
'''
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
json.dump({"name": "TDS Plasma", "short_name": "TDS Plasma", "start_url": "./", "scope": "./", "display": "standalone",
  "background_color": "#1b2226", "theme_color": "#1b2226", "description": "DXF to plasma G-code for the TDS Fab table",
  "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}],
  "file_handlers": [{"action": "./", "accept": {"application/dxf": [".dxf"]}}]}, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
ver = hashlib.sha1(h.encode()).hexdigest()[:10]
open(os.path.join(out, 'sw.js'), 'w').write(f'''const C='tds-plasma-{ver}', F=['./','index.html','manifest.json','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{{e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting()))}});
self.addEventListener('activate',e=>{{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))}});
self.addEventListener('fetch',e=>{{if(e.request.method!=='GET')return;e.respondWith(fetch(e.request).then(r=>{{if(r.ok&&new URL(e.request.url).origin===location.origin){{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c))}}return r}}).catch(()=>caches.match(e.request,{{ignoreSearch:true}}).then(r=>r||caches.match('index.html'))))}});
''')
print(os.listdir(out))
