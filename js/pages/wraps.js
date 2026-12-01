/* Can Wraps page — preview and print a barcode wrap for every product (incl. the secret drink). */
(function () {
  const { esc } = App;
  function render(el) {
    const photo = new URL('img/dr-wright.png', location.href).href;
    const items = App.refs.items.filter((i) => i.item_type !== 'component').sort((a, b) => a.barcode.localeCompare(b.barcode));
    el.innerHTML = `
      <div class="page-head"><div><h1>Can Wraps</h1><p>Print-ready wraps for every product, sized for a standard 12 oz can (8.5 × 4 in incl. a glue strip). Each carries a scannable Code128 barcode, so a wrapped can scans at the POS like a real product.</p></div>
        <button class="btn primary" id="all">${App.icon('print')} Print all wraps</button></div>
      <div class="callout" style="margin-bottom:16px">Print tips: <b>Landscape</b>, scale <b>100% / Actual size</b> (not "Fit to page"), color on. Cut along the dashed line, wrap around the can, and glue or tape the striped end under the other edge.</div>
      ${items.map((i) => `<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${esc(i.name)} ${i.is_secret ? '<span class="badge b-coral">Secret menu</span>' : ''}${i.item_type === 'kit' ? '<span class="badge b-teal plain">carton label</span>' : ''}</h3>
        <button class="btn sm" data-one="${i.id}">${App.icon('print')} Print this wrap</button></div>
        <div class="card-b" style="overflow-x:auto"><div style="width:816px;max-width:100%">${Wraps.svg(i, { photo }).replace('width="8.5in" height="4in"', 'width="100%"')}</div></div></div>`).join('')}`;
    el.querySelector('#all').onclick = () => App.printHTML(items.map((i) => Wraps.page(i, { photo })).join(''), 'Kauai Energy can wraps', Wraps.PRINT_CSS);
    el.querySelectorAll('[data-one]').forEach((b) => b.onclick = () => { const i = App.refs.item[b.dataset.one]; App.printHTML(Wraps.page(i, { photo }), i.name + ' wrap', Wraps.PRINT_CSS); });
  }
  App.init({ page: 'wraps', title: 'Can Wraps', group: 'Operations', render });
})();
