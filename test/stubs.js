/* LOCAL TEST ONLY — minimal stand-ins for Chart.js / JsBarcode / html5-qrcode (CDNs unreachable in the sandbox).
   They validate the arguments the app passes so misuse still shows up as an error. */
(function () {
  if (!window.Chart) {
    window.__charts = [];
    window.Chart = class {
      constructor(canvas, cfg) {
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Chart: canvas expected');
        if (!cfg || !cfg.data || !Array.isArray(cfg.data.datasets)) throw new Error('Chart: data.datasets missing');
        cfg.data.datasets.forEach((d) => { if (!cfg.type && !d.type) throw new Error('Chart: dataset without type'); if (!Array.isArray(d.data)) throw new Error('Chart: dataset.data must be array'); });
        this.cfg = cfg; window.__charts.push(cfg);
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#d5f1ef'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      destroy() {}
    };
    window.Chart.defaults = { font: {}, color: '' };
  }
  if (!window.JsBarcode) {
    window.JsBarcode = function (svg, value, opts) {
      if (!value) throw new Error('JsBarcode: empty value');
      if (opts && opts.format !== 'CODE128') throw new Error('unexpected format');
      svg.setAttribute('width', '200'); svg.setAttribute('height', '80');
      svg.innerHTML = `<rect x="0" y="0" width="200" height="60" fill="#000" opacity=".15"/><text x="100" y="76" text-anchor="middle" font-size="14">${value}</text>`;
    };
  }
})();
