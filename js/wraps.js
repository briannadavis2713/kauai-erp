/* Can wraps: print-ready SVG wraps for every product, with a scannable Code128 barcode.
   Self-contained (own Code128 encoder) so they print identically from the app or a saved PDF.
   Size: 8.5 in x 4 in = a 12 oz can (8.17 in around) + an overlap/glue strip. */
(function () {
  'use strict';
  const P = ["212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112"];
  function code128(value) {                       // Code 128, set B
    const vals = [104].concat([...String(value)].map((c) => c.charCodeAt(0) - 32));
    let sum = 104; vals.slice(1).forEach((v, i) => (sum += v * (i + 1)));
    vals.push(sum % 103, 106);
    return vals.map((v) => P[v]).join('');
  }
  function bars(value, x, y, module, h) {
    let cx = x, out = ''; const w = code128(value);
    for (let i = 0; i < w.length; i++) { const n = Number(w[i]) * module; if (i % 2 === 0) out += `<rect x="${cx.toFixed(2)}" y="${y}" width="${n.toFixed(2)}" height="${h}" fill="#000"/>`; cx += n; }
    return { svg: out, width: cx - x };
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DISPLAY = "'Anton','Archivo Black','Arial Black',Impact,sans-serif";
  const HEAVY = "'Archivo Black','Arial Black','Helvetica Neue',Arial,sans-serif";

  // ---------- brand mark: hibiscus sun + wave breaking into a lightning bolt ----------
  function logo(x, y, s, c1 = '#ffd166', c2 = '#f26b55', id = 'lg') {
    const k = s / 100;
    return `<g transform="translate(${x} ${y}) scale(${k})">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset=".62" stop-color="${c2}"/></linearGradient>
        <clipPath id="${id}c"><circle cx="50" cy="50" r="46"/></clipPath></defs>
      <circle cx="50" cy="50" r="50" fill="#fff"/>
      <circle cx="50" cy="50" r="46" fill="url(#${id})"/>
      <g clip-path="url(#${id}c)">
        <circle cx="50" cy="60" r="24" fill="#fff" opacity=".28"/>
        <path d="M0 64 C 14 56, 26 56, 38 63 S 64 72, 100 58 V 100 H 0 Z" fill="#0f7b7c"/>
        <path d="M0 78 C 16 70, 30 72, 44 78 S 72 86, 100 74 V 100 H 0 Z" fill="#0b4f51"/>
        <path d="M0 64 C 14 56, 26 56, 38 63 S 64 72, 100 58" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>
      </g>
      <path d="M57 10 L 35 52 L 49 52 L 40 90 L 68 42 L 53 42 L 64 10 Z" fill="#fff" stroke="#0b3b3c" stroke-width="3" stroke-linejoin="round"/>
    </g>`;
  }
  function wordmark(cx, y, ink, scale = 1) {
    return `<g transform="translate(${cx} ${y}) scale(${scale})" text-anchor="middle" fill="${ink}">
      <text x="0" y="0" font-family="${HEAVY}" font-size="30" letter-spacing="5" font-style="italic">KAUAI</text>
      <text x="0" y="17" font-family="Helvetica,Arial,sans-serif" font-weight="700" font-size="11" letter-spacing="9.5">ENERGY</text></g>`;
  }

  const D = {
    '12345': { name: 'AÇAÍ', c1: '#c04bc0', c2: '#3b0d44', glow: '#ff7bf2', ink: '#fff', tag: 'Deep berry power', flavor: 'açaí', art: 'berries' },
    '12346': { name: 'BANANA', c1: '#ffe14d', c2: '#f29d00', glow: '#fff6b0', ink: '#1d1400', tag: 'Smooth sunny boost', flavor: 'banana', art: 'banana' },
    '12347': { name: 'COCONUT', c1: '#c79a6e', c2: '#3b2414', glow: '#fff3e0', ink: '#fff', tag: 'Creamy island refresh', flavor: 'coconut', art: 'coconut' },
    '12348': { name: 'OCEAN WATER', c1: '#36c5f4', c2: '#06315c', glow: '#b9f2ff', ink: '#fff', tag: 'Sea-mineral electrolytes', flavor: 'ocean mineral & sea salt', art: 'waves' },
    '12349': { name: 'PINEAPPLE', c1: '#ffcf33', c2: '#f0590e', glow: '#fff1b8', ink: '#1f0d00', tag: 'Bright tropical zing', flavor: 'pineapple', art: 'pineapple' },
    '12350': { name: 'VARIETY', c1: '#f26b55', c2: '#0f6466', glow: '#ffe3dd', ink: '#fff', tag: 'All five island flavors', flavor: 'assorted', art: 'variety', carton: true },
    '12351': { name: 'WRIGHT', c1: '#8a5a37', c2: '#160b05', glow: '#f3d68a', ink: '#f3d68a', tag: 'Always the Wright choice.', flavor: 'milk-chocolate truffle', art: 'photo', secret: true }
  };

  function art(kind, cx, cy, d, photo, uid) {
    const g = `ag${uid}`;
    switch (kind) {
      case 'berries': return `<defs><radialGradient id="${g}" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#d77ad6"/><stop offset=".55" stop-color="#5d1866"/><stop offset="1" stop-color="#2a0730"/></radialGradient></defs>
        <path d="M${cx - 4} ${cy - 62} q -10 -26 18 -38 q 4 22 -12 38" fill="#3fa34d"/><path d="M${cx + 2} ${cy - 60} q 24 -18 44 -2 q -22 10 -44 2" fill="#2f8a3d"/>` +
        [[-34, -22], [0, -36], [34, -20], [-46, 12], [-14, 6], [18, 8], [48, 14], [-28, 40], [6, 40], [36, 44], [-8, 70], [22, 72]].map(([x, y]) => `<circle cx="${cx + x}" cy="${cy + y}" r="19" fill="url(#${g})"/><circle cx="${cx + x - 6}" cy="${cy + y - 7}" r="4.5" fill="#fff" opacity=".7"/>`).join('');
      case 'banana': return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff38a"/><stop offset="1" stop-color="#f2b705"/></linearGradient></defs>` +
        [[-14, 0, -18], [10, 14, -6], [30, 30, 8]].map(([dx, dy, rot]) => `<g transform="rotate(${rot} ${cx} ${cy}) translate(${dx} ${dy})"><path d="M${cx - 78} ${cy - 40} C ${cx - 60} ${cy + 46}, ${cx + 56} ${cy + 50}, ${cx + 82} ${cy - 34} C ${cx + 46} ${cy + 12}, ${cx - 38} ${cy + 10}, ${cx - 78} ${cy - 40} Z" fill="url(#${g})" stroke="#6b4a00" stroke-width="3"/><path d="M${cx + 82} ${cy - 34} l 8 -10" stroke="#4a3200" stroke-width="7" stroke-linecap="round"/></g>`).join('');
      case 'coconut': return `<defs><radialGradient id="${g}" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#9b6b43"/><stop offset="1" stop-color="#3a2212"/></radialGradient></defs>
        <circle cx="${cx - 30}" cy="${cy + 10}" r="58" fill="url(#${g})"/><circle cx="${cx - 30}" cy="${cy + 10}" r="58" fill="none" stroke="#24150a" stroke-width="3" stroke-dasharray="3 6"/>
        <circle cx="${cx + 40}" cy="${cy - 10}" r="54" fill="#3a2212"/><circle cx="${cx + 40}" cy="${cy - 10}" r="44" fill="#fffaf2"/><circle cx="${cx + 40}" cy="${cy - 10}" r="36" fill="#f3eadb"/>
        <path d="M${cx + 14} ${cy - 26} q 26 -14 52 0" stroke="#fff" stroke-width="5" fill="none" opacity=".8" stroke-linecap="round"/>`;
      case 'waves': return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9fbff"/><stop offset="1" stop-color="#7fdcff"/></linearGradient></defs>` +
        [0, 30, 60].map((o, i) => `<path d="M${cx - 90} ${cy - 30 + o} c 22 -26 44 -26 60 0 s 38 26 60 0 s 38 -26 60 0 s 22 22 30 10" fill="none" stroke="url(#${g})" stroke-width="${10 - i * 2}" stroke-linecap="round" opacity="${1 - i * .2}"/>`).join('') +
        `<circle cx="${cx + 60}" cy="${cy - 62}" r="8" fill="#fff" opacity=".7"/><circle cx="${cx + 78}" cy="${cy - 78}" r="5" fill="#fff" opacity=".5"/><circle cx="${cx + 44}" cy="${cy - 84}" r="4" fill="#fff" opacity=".5"/>`;
      case 'pineapple': return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe066"/><stop offset="1" stop-color="#f29d00"/></linearGradient><clipPath id="${g}c"><ellipse cx="${cx}" cy="${cy + 22}" rx="48" ry="64"/></clipPath></defs>` +
        [[-34, -46, -32], [-14, -54, -12], [0, -60, 0], [14, -54, 12], [34, -46, 32]].map(([x, y, r]) => `<path d="M${cx} ${cy - 38} q ${x / 2} ${y / 2} ${x} ${y}" stroke="#2f8a3d" stroke-width="11" stroke-linecap="round" fill="none" transform="rotate(${r / 3} ${cx} ${cy - 38})"/>`).join('') +
        `<ellipse cx="${cx}" cy="${cy + 22}" rx="48" ry="64" fill="url(#${g})" stroke="#7a4300" stroke-width="3"/><g clip-path="url(#${g}c)" stroke="#a85c00" stroke-width="2.5">` +
        [...Array(9).keys()].map((i) => `<line x1="${cx - 60}" y1="${cy - 50 + i * 18}" x2="${cx + 60}" y2="${cy - 10 + i * 18}"/><line x1="${cx + 60}" y1="${cy - 50 + i * 18}" x2="${cx - 60}" y2="${cy - 10 + i * 18}"/>`).join('') + `</g>`;
      case 'variety': return [['#c04bc0', -52, -24], ['#ffd23f', 0, -40], ['#a07a58', 52, -24], ['#36c5f4', -28, 26], ['#ffb43b', 28, 26]].map(([c, x, y]) =>
        `<g transform="translate(${cx + x} ${cy + y})"><rect x="-22" y="-36" width="44" height="72" rx="10" fill="${c}" stroke="#fff" stroke-width="3"/><rect x="-14" y="-40" width="28" height="7" rx="3" fill="#ddd"/><rect x="-16" y="-20" width="8" height="40" rx="4" fill="#fff" opacity=".35"/></g>`).join('');
      case 'photo': return `<defs><clipPath id="${g}"><circle cx="${cx}" cy="${cy}" r="74"/></clipPath><linearGradient id="${g}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2c2"/><stop offset=".5" stop-color="#d9a93f"/><stop offset="1" stop-color="#8a6420"/></linearGradient></defs>
        <circle cx="${cx}" cy="${cy}" r="84" fill="url(#${g}r)"/>` + (photo ? `<image href="${photo}" x="${cx - 74}" y="${cy - 74}" width="148" height="148" preserveAspectRatio="xMidYMin slice" clip-path="url(#${g})"/>` : `<circle cx="${cx}" cy="${cy}" r="74" fill="#3a2214"/>`) +
        `<circle cx="${cx}" cy="${cy}" r="74" fill="none" stroke="#160b05" stroke-width="3"/>`;
    }
    return '';
  }

  function svg(item, opts = {}) {
    const d = D[item.barcode] || { name: item.name.toUpperCase(), c1: '#14a3a1', c2: '#0b3b3c', glow: '#d5f1ef', ink: '#fff', tag: '', flavor: 'natural', art: 'variety' };
    const W = 816, H = 384, ink = d.ink, u = item.barcode, dark = ink !== '#fff' && !d.secret ? '#1a1206' : '#fff';
    const bc = bars(item.barcode, 0, 0, 1.3, 30);
    const nameSize = d.secret ? 72 : d.name.length > 8 ? 70 : d.name.length > 6 ? 84 : 96;
    const tl = Math.min(300, d.name.length * nameSize * 0.47);
    const price = item.price ? '$' + Number(item.price).toFixed(2) : '';
    return `<svg class="wrap" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="8.5in" height="4in" font-family="Helvetica, Arial, sans-serif">
  <defs>
    <linearGradient id="bg${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${d.c1}"/><stop offset="1" stop-color="${d.c2}"/></linearGradient>
    <linearGradient id="sh${u}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="gl${u}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${d.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${d.glow}" stop-opacity="0"/></radialGradient>
    <pattern id="dots${u}" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="${ink === '#fff' ? '#fff' : '#000'}" opacity=".14"/></pattern>
    <pattern id="hatch${u}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="#fff"/><rect width="4" height="10" fill="#c9c9c9"/></pattern>
    <clipPath id="clip${u}"><rect width="${W - 26}" height="${H}"/></clipPath>
  </defs>
  <g clip-path="url(#clip${u})">
    <rect width="${W}" height="${H}" fill="url(#bg${u})"/>
    <rect width="${W}" height="${H}" fill="url(#dots${u})"/>
    <!-- diagonal speed stripes -->
    <path d="M250 ${H} L 360 0 L 400 0 L 290 ${H} Z" fill="#fff" opacity=".10"/>
    <path d="M300 ${H} L 410 0 L 425 0 L 315 ${H} Z" fill="#fff" opacity=".14"/>
    <path d="M520 ${H} L 630 0 L 690 0 L 580 ${H} Z" fill="#000" opacity=".10"/>
    <!-- hibiscus watermark -->
    <g transform="translate(675 205)" opacity="${d.secret ? .10 : .16}">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-58" rx="34" ry="58" fill="#fff" transform="rotate(${a})"/>`).join('')}<circle r="16" fill="#fff"/></g>
    <circle cx="430" cy="196" r="190" fill="url(#gl${u})"/>
    <!-- can sheen -->
    <rect x="${W * 0.28}" width="70" height="${H}" fill="url(#sh${u})"/>
    <rect x="${W * 0.82}" width="30" height="${H}" fill="url(#sh${u})" opacity=".6"/>
    ${d.secret ? `<rect x="6" y="6" width="${W - 38}" height="${H - 12}" fill="none" stroke="#f3d68a" stroke-width="2" opacity=".8"/><rect x="12" y="12" width="${W - 50}" height="${H - 24}" fill="none" stroke="#f3d68a" stroke-width="1" opacity=".5"/>` : ''}
  </g>

  <!-- FRONT -->
  ${logo(398, 20, 64, d.secret ? '#fff2c2' : '#ffd166', d.secret ? '#c9973a' : '#f26b55', 'lg' + u)}
  ${wordmark(430, 118, ink, 1)}
  ${d.secret ? `<g text-anchor="middle"><rect x="362" y="146" width="136" height="20" rx="10" fill="#f3d68a"/><text x="430" y="160.5" font-size="11" font-weight="900" letter-spacing="3" fill="#160b05">SECRET MENU</text>
      <text x="430" y="196" font-family="${DISPLAY}" font-size="24" letter-spacing="6" fill="${ink}">CHOOSE THE</text></g>` : ''}
  <g transform="translate(430 ${d.secret ? 272 : 226}) skewX(-8)" text-anchor="middle">
    <text x="4" y="5" font-family="${DISPLAY}" font-size="${nameSize}" fill="#000" opacity=".28" textLength="${tl}" lengthAdjust="spacingAndGlyphs">${esc(d.name)}</text>
    <text x="0" y="0" font-family="${DISPLAY}" font-size="${nameSize}" fill="${ink}" stroke="${d.secret ? '#160b05' : d.c2}" stroke-width="1.5" paint-order="stroke" textLength="${tl}" lengthAdjust="spacingAndGlyphs">${esc(d.name)}</text>
  </g>
  <text x="430" y="${d.secret ? 294 : 266}" text-anchor="middle" font-size="14" font-style="italic" font-weight="700" fill="${ink}">${esc(d.tag)}</text>
  <g text-anchor="middle" fill="${ink}">
    <rect x="${d.secret ? 312 : 345}" y="${d.secret ? 304 : 280}" width="${d.secret ? 236 : 170}" height="24" rx="12" fill="${ink === '#fff' || d.secret ? '#000' : '#fff'}" opacity=".28"/>
    <text x="430" y="${d.secret ? 320 : 296}" font-size="11" font-weight="900" letter-spacing="2">${d.secret ? 'MILK-CHOCOLATE TRUFFLE' : d.carton ? '12 × 12 FL OZ CANS' : '160 MG CAFFEINE'}</text>
    <text x="430" y="356" font-size="11.5" font-weight="700" letter-spacing="3">ENERGY DRINK · 12 FL OZ (355 mL)</text>
  </g>

  <!-- RIGHT: hero art -->
  <g>${d.secret ? art('photo', 672, 168, d, opts.photo, u) : art(d.art, 672, 168, d, null, u)}</g>
  <text x="672" y="${d.secret ? 288 : 300}" text-anchor="middle" font-size="12" font-weight="800" letter-spacing="2" fill="${ink}">${d.secret ? 'INSPIRED BY DR. WRIGHT' : 'BREWED WITH ALOHA'}</text>
  <text x="672" y="${d.secret ? 305 : 317}" text-anchor="middle" font-size="10.5" fill="${ink}" opacity=".9">${d.secret ? 'Ask for it by name. Or don’t.' : 'Phoenix, Arizona · Please recycle'}</text>

  <!-- LEFT: back panel -->
  <g fill="${ink}">
    <rect x="22" y="22" width="232" height="254" rx="12" fill="${ink === '#fff' || d.secret ? '#000' : '#fff'}" opacity=".22"/>
    <text x="38" y="48" font-size="10.5" font-weight="900" letter-spacing="2">INGREDIENTS</text>
    ${wrapText(`Purified water, cane sugar, natural ${d.flavor} flavor, citric acid, amino acid blend (taurine, L-theanine), B-vitamin premix (niacin, B6, B12), caffeine.`, 38, 64, 205, 9.5, 12)}
    <line x1="38" y1="134" x2="238" y2="134" stroke="${ink}" stroke-width="2"/>
    <text x="38" y="152" font-size="13" font-weight="900">${d.carton ? 'Pack Facts' : 'Drink Facts'}</text>
    ${(d.carton ? [['Contents', '12 cans'], ['Açaí · Pineapple', '3 each'], ['Banana · Coconut', '2 each'], ['Ocean Water', '2']] : [['Serving', '1 can (355 mL)'], ['Calories', '110'], ['Total sugars', '27 g'], ['Caffeine', '160 mg'], ['B-vitamins', '100% DV']]).map(([a, b], i) =>
      `<text x="38" y="${172 + i * 16}" font-size="10.5">${esc(a)}</text><text x="238" y="${172 + i * 16}" font-size="10.5" font-weight="800" text-anchor="end">${esc(b)}</text><line x1="38" y1="${176 + i * 16}" x2="238" y2="${176 + i * 16}" stroke="${ink}" stroke-width=".5" opacity=".5"/>`).join('')}
    <text x="38" y="262" font-size="8">Not for children, pregnant women or people sensitive to caffeine.</text>
  </g>
  <!-- small barcode tag -->
  <g transform="translate(30 290)">
    <rect width="${bc.width + 24}" height="60" rx="6" fill="#fff"/>
    <g transform="translate(12 8)">${bc.svg}</g>
    <text x="${(bc.width + 24) / 2}" y="52" font-size="10" text-anchor="middle" fill="#000" font-family="Menlo, Consolas, monospace" letter-spacing="2">${esc(item.barcode)}</text>
  </g>
  <g fill="${ink}" font-size="10">
    <text x="${bc.width + 70}" y="306" font-weight="900" letter-spacing="1">KAUAI ENERGY CO.</text>
    <text x="${bc.width + 70}" y="321" opacity=".9">Item #${esc(item.barcode)}${price ? ' · ' + price : ''}</text>
    <text x="${bc.width + 70}" y="336" opacity=".9">kauaienergy.test</text>
  </g>

  <!-- glue strip + cut line -->
  <rect x="${W - 26}" y="0" width="26" height="${H}" fill="url(#hatch${u})"/>
  <text x="${W - 9}" y="${H / 2}" font-size="9" fill="#555" transform="rotate(-90 ${W - 9} ${H / 2})" text-anchor="middle" letter-spacing="2">GLUE / OVERLAP</text>
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" fill="none" stroke="#999" stroke-width="1.5" stroke-dasharray="6 4"/>
</svg>`;
  }
  function wrapText(text, x, y, width, size, lh) {
    const words = text.split(' '), lines = []; let cur = '';
    const max = Math.floor(width / (size * 0.52));
    words.forEach((w) => { if ((cur + ' ' + w).trim().length > max) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w; });
    if (cur.trim()) lines.push(cur.trim());
    return lines.map((l, i) => `<text x="${x}" y="${y + i * lh}" font-size="${size}">${esc(l)}</text>`).join('');
  }
  const PRINT_CSS = '@page{size:letter landscape;margin:0.25in} body{padding:0!important;margin:0} .wp{height:7.9in;display:flex;flex-direction:column;align-items:center;justify-content:center;page-break-after:always;break-after:page} .wp:last-child{page-break-after:auto;break-after:auto} .wp p{font:11px Helvetica,Arial;color:#666;margin:8px 0 0} svg.wrap{width:8.5in;height:4in}';
  const page = (item, opts) => `<div class="wp">${svg(item, opts)}<p>${esc(item.name)} · cut on the dashed line · print at 100% (actual size), landscape</p></div>`;
  window.Wraps = { svg, page, code128, logo, wordmark, art, PRINT_CSS, designs: D };
})();
