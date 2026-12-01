"""Builds docs/can-wraps.pdf from js/wraps.js (same code the app uses) and checks every barcode decodes."""
import base64, json, os, sys, subprocess
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
items = json.loads(subprocess.run(['psql', '-d', 'erp', '-At', '-c', "select json_agg(json_build_object('id',id,'name',name,'barcode',barcode,'price',price,'item_type',item_type) order by barcode) from items where item_type<>'component'"], capture_output=True, text=True).stdout)
photo = 'data:image/png;base64,' + base64.b64encode(open(os.path.join(ROOT, 'img/dr-wright.png'), 'rb').read()).decode()
js = open(os.path.join(ROOT, 'js/wraps.js')).read()
html = f"""<!doctype html><html><head><meta charset="utf-8"><script>{js}</script><style id="pc"></style></head><body><div id="out"></div>
<script>const items={json.dumps(items)};document.getElementById('pc').textContent=Wraps.PRINT_CSS;
document.getElementById('out').innerHTML=items.map(i=>Wraps.page(i,{{photo:'{photo}'}})).join('');</script></body></html>"""
os.makedirs(os.path.join(ROOT, 'docs'), exist_ok=True)
open('/tmp/wraps.html', 'w').write(html)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(device_scale_factor=3); pg.goto('file:///tmp/wraps.html')
    pg.pdf(path=os.path.join(ROOT, 'docs/can-wraps.pdf'), landscape=True, format='Letter', print_background=True, prefer_css_page_size=True)
    pg.set_viewport_size({'width': 900, 'height': 500})
    for i, el in enumerate(pg.query_selector_all('svg.wrap')):
        el.screenshot(path=f'/tmp/wrap_{items[i]["barcode"]}.png')
    b.close()
# independent Code128 decode of every rendered barcode (start code, symbols, checksum, stop)
r = subprocess.run([sys.executable, os.path.join(ROOT, 'test/decode128.py')] + [i['barcode'] for i in items])
print(r.returncode == 0 and 'all barcodes decode' or 'BARCODE CHECK FAILED'); sys.exit(r.returncode)
