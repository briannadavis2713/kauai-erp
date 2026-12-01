"""Renders the book cover + chapter banners (PNG) from the can-wrap artwork in js/wraps.js."""
import base64, json, os, subprocess
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'book-art'); os.makedirs(OUT, exist_ok=True)
items = json.loads(subprocess.run(['psql', '-d', 'erp', '-At', '-c', "select json_agg(json_build_object('id',id,'name',name,'barcode',barcode,'price',price,'item_type',item_type) order by barcode) from items where item_type<>'component'"], capture_output=True, text=True).stdout)
photo = 'data:image/png;base64,' + base64.b64encode(open(os.path.join(ROOT, 'img/dr-wright.png'), 'rb').read()).decode()
chapters = [('12345', 'ERP in plain English'), ('12348', 'Getting in'), ('12349', 'Selling'), ('12346', 'Inventory & barcodes'), ('12347', 'Buying'),
            ('12345', 'Making'), ('12348', 'MRP step by step'), ('12349', 'Money & reports'), ('12351', 'The wow features'), ('12350', 'Cheat sheet & glossary'), ('12347', 'When something goes wrong')]
js = open(os.path.join(ROOT, 'js/wraps.js')).read()
html = """<!doctype html><html><head><meta charset="utf-8"><script>%s</script>
<style>body{margin:0;background:#fff} .box{display:block}</style></head><body><div id="out"></div><script>
const items=%s, photo='%s', chapters=%s, W=Wraps, D=W.designs;
const F="'Anton',Impact,sans-serif", H="'Archivo Black','Arial Black',sans-serif";
function can(it, x, y, w, h, i){ // a can = the front of its wrap inside a can silhouette
  const id='c'+i, s=W.svg(it,{photo}).replace(/^<svg[^>]*>/,'').replace(/<\\/svg>$/,'');
  const vw=290, vx=285, sc=w/vw;
  return `<g transform="translate(${x} ${y})"><defs><clipPath id="${id}"><rect x="0" y="0" width="${w}" height="${h}" rx="${w*0.12}"/></clipPath>
    <linearGradient id="${id}s" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".25" stop-color="#fff" stop-opacity=".25"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient></defs>
    <rect x="${w*0.08}" y="-14" width="${w*0.84}" height="22" rx="10" fill="#cfd5d8" stroke="#8b9499" stroke-width="2"/>
    <rect x="${w*0.08}" y="${h-8}" width="${w*0.84}" height="20" rx="10" fill="#b9c0c4" stroke="#8b9499" stroke-width="2"/>
    <g clip-path="url(#${id})"><g transform="scale(${sc} ${h/384}) translate(${-vx} 0)">${s}</g><rect width="${w}" height="${h}" fill="url(#${id}s)"/></g></g>`;
}
function cover(){
  const order=['12345','12346','12347','12348','12349','12351'], cw=190, ch=360;
  const cans=order.map((b,i)=>can(items.find(x=>x.barcode===b), 70+i*245, 470 + (i%%2)*30, cw, ch, i)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b3b3c"/><stop offset=".6" stop-color="#0f6466"/><stop offset="1" stop-color="#f26b55"/></linearGradient>
    <pattern id="d" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#fff" opacity=".12"/></pattern></defs>
    <rect width="1600" height="1000" fill="url(#bg)"/><rect width="1600" height="1000" fill="url(#d)"/>
    <path d="M900 1000 L 1200 0 L 1300 0 L 1000 1000 Z" fill="#fff" opacity=".07"/><path d="M1050 1000 L 1350 0 L 1380 0 L 1080 1000 Z" fill="#fff" opacity=".1"/>
    <g transform="translate(1330 230)" opacity=".14">${[0,72,144,216,288].map(a=>`<ellipse cx="0" cy="-120" rx="70" ry="120" fill="#fff" transform="rotate(${a})"/>`).join('')}</g>
    ${W.logo(80,60,150,'#ffd166','#f26b55','cl')}
    <text x="260" y="140" font-family="${H}" font-style="italic" font-size="78" letter-spacing="10" fill="#fff">KAUAI</text>
    <text x="266" y="185" font-family="Helvetica,Arial" font-weight="700" font-size="26" letter-spacing="22" fill="#d5f1ef">ENERGY ERP</text>
    <g transform="translate(80 360) skewX(-8)"><text font-family="${F}" font-size="150" fill="#000" opacity=".3" x="6" y="6">FOR DUMMIES</text><text font-family="${F}" font-size="150" fill="#ffd166" stroke="#0b3b3c" stroke-width="3" paint-order="stroke">FOR DUMMIES</text></g>
    <text x="84" y="420" font-family="Helvetica,Arial" font-weight="700" font-size="30" fill="#fff">Run it. Demo it. Explain it. No experience required.</text>
    ${cans}
    <text x="1520" y="975" text-anchor="end" font-family="Helvetica,Arial" font-weight="700" font-size="20" letter-spacing="4" fill="#fff" opacity=".85">GSCM 401 · TEAM EDITION</text></svg>`;
}
function banner(n, bc, title){
  const d=D[bc], ink=d.ink;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="260" viewBox="0 0 1600 260"><defs><linearGradient id="b${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${d.c1}"/><stop offset="1" stop-color="${d.c2}"/></linearGradient>
    <pattern id="d${n}" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.5" fill="${ink==='#fff'||d.secret?'#fff':'#000'}" opacity=".14"/></pattern>
    <radialGradient id="gl${n}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${d.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${d.glow}" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="260" rx="28" fill="url(#b${n})"/><rect width="1600" height="260" rx="28" fill="url(#d${n})"/>
    <path d="M700 260 L 790 0 L 860 0 L 770 260 Z" fill="#fff" opacity=".10"/><path d="M800 260 L 890 0 L 910 0 L 820 260 Z" fill="#fff" opacity=".14"/>
    <circle cx="1350" cy="130" r="170" fill="url(#gl${n})"/>
    <g transform="translate(1350 130)" opacity=".16">${[0,72,144,216,288].map(a=>`<ellipse cx="0" cy="-80" rx="48" ry="80" fill="#fff" transform="rotate(${a})"/>`).join('')}</g>
    ${W.logo(50,50,90,d.secret?'#fff2c2':'#ffd166',d.secret?'#c9973a':'#f26b55','bl'+n)}
    <text x="170" y="95" font-family="Helvetica,Arial" font-weight="800" font-size="24" letter-spacing="10" fill="${ink}">CHAPTER ${n}</text>
    <g transform="translate(170 190) skewX(-8)"><text font-family="${F}" font-size="88" fill="#000" opacity=".25" x="4" y="4">${title.toUpperCase()}</text><text font-family="${F}" font-size="88" fill="${ink}">${title.toUpperCase()}</text></g>
    <g transform="translate(1350 130) scale(.8) translate(-1350 -130)">${W.art(d.art, 1350, 120, d, photo, 'b'+n)}</g></svg>`;
}
document.getElementById('out').innerHTML = `<div class="box" id="cover">${cover()}</div>` + chapters.map(([bc,t],i)=>`<div class="box" id="ch${i+1}">${banner(i+1,bc,t)}</div>`).join('');
</script></body></html>""" % (js, json.dumps(items), photo, json.dumps(chapters))
open('/tmp/book.html', 'w').write(html)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1700, 'height': 1100}, device_scale_factor=1)
    pg.goto('file:///tmp/book.html'); pg.wait_for_timeout(400)
    pg.query_selector('#cover svg').screenshot(path=f'{OUT}/cover.png')
    for i in range(1, len(chapters) + 1): pg.query_selector(f'#ch{i} svg').screenshot(path=f'{OUT}/chapter-{i:02d}.png')
    b.close()
print('ok', sorted(os.listdir(OUT)))
