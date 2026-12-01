/* Barcode labels — printable Code128 sheet for every item (bring these to the demo!). */
(function () {
  const { esc, fmt } = App;
  let type = 'all', copies = 1;
  function sheet() {
    const items = App.refs.items.filter((i) => type === 'all' || (type === 'finished' ? i.item_type !== 'component' : i.item_type === 'component'));
    const out = [];
    items.forEach((i) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      try { window.JsBarcode(svg, String(i.barcode), { format: 'CODE128', width: 2.2, height: 60, fontSize: 16, margin: 4, displayValue: true }); } catch (e) {}
      for (let k = 0; k < copies; k++) out.push(`<div class="label"><div class="ln">${esc(i.name)}</div>${svg.outerHTML}
        <div class="ls">${i.item_type === 'component' ? `Component · ${esc(i.uom)} · ${esc(App.refs.sup[i.supplier_id]?.name || '')}` : `${fmt.money(i.price)} / ${esc(i.uom)} · Kauai Energy`}</div></div>`);
    });
    return `<div class="label-sheet">${out.join('')}</div>`;
  }
  function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Barcode Labels</h1><p>Every item carries a Code128 barcode. Print this sheet, cut out the labels and stick them on cans/bins. They scan with a USB scanner (keyboard input) or a phone camera on the POS, Inventory, Purchasing and Returns screens.</p></div>
        <div class="row"><div class="seg" id="ty"><button data-v="all" class="on">All items (${App.refs.items.length})</button><button data-v="finished">Finished goods</button><button data-v="component">Components</button></div>
        <label class="row small">Copies each <input id="cp" type="number" min="1" max="10" value="1" style="width:64px"></label>
        <button class="btn primary" id="print">${App.icon('print')} Print labels</button></div></div>
      <div class="card"><div class="card-b" id="sheet"></div></div>`;
    const draw = () => (el.querySelector('#sheet').innerHTML = sheet());
    el.querySelector('#ty').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.v; el.querySelectorAll('#ty button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    el.querySelector('#cp').onchange = (e) => { copies = Math.min(Math.max(Number(e.target.value) || 1, 1), 10); draw(); };
    el.querySelector('#print').onclick = () => App.printHTML(sheet(), 'Kauai Energy barcode labels');
    App.Scanner.listen((c) => { const i = App.refs.byBarcode[c]; App.toast(i ? `Scanner test OK: <b>${esc(i.name)}</b> (${esc(c)})` : `Scanned ${esc(c)} — not an item`, i ? 'ok' : 'err'); });
    draw();
  }
  App.init({ page: 'labels', title: 'Barcode Labels', group: 'Operations', render });
})();
