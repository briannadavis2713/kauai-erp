/* How-To Guide — searchable step-by-step instructions + glossary (printable). */
(function () {
  const { esc } = App;
  const ROLE_START = {
    manager: ['signin', 'financials', 'reports', 'whatif', 'settings'], cashier: ['signin', 'pos', 'returns', 'so', 'fulfill'],
    warehouse: ['signin', 'receive', 'transfer', 'adjust', 'mrp'], production: ['signin', 'production', 'prodreport', 'mrp', 'planning']
  };
  const card = (t, open) => `<details class="card help-topic" ${open ? 'open' : ''} id="h-${t.id}" style="margin-bottom:10px">
    <summary class="card-h" style="cursor:pointer;list-style:none"><h3>${esc(t.title)}</h3><span class="row"><span class="badge b-teal plain">${esc(t.roles)}</span>
      <a class="btn sm" href="${t.page}">Open page →</a></span></summary>
    <div class="card-b"><ol style="margin:0;padding-left:20px;line-height:1.7">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div></details>`;
  function render(el) {
    const mine = (ROLE_START[App.profile.role] || []).map((id) => HELP_TOPICS.find((t) => t.id === id));
    el.innerHTML = `
      <div class="page-head"><div><h1>How-To Guide</h1><p>Step-by-step instructions for every task in the Kauai Energy ERP. Search, click a topic, or click <b>Ask Mr. Right</b> (bottom right) and type a question.</p></div>
        <div class="row"><input id="q" placeholder="Search: return, receive, EOQ…" style="width:260px"><button class="btn" id="pr">${App.icon('print')} Print guide</button></div></div>
      <div class="callout" style="margin-bottom:16px"><b>Start here as ${esc(App.profile.role)}:</b> ${mine.map((t) => `<a href="#h-${t.id}" data-jump="${t.id}">${esc(t.title)}</a>`).join(' · ')}</div>
      <div class="grid g-2-1"><div id="topics">${HELP_TOPICS.map((t) => card(t)).join('')}</div>
        <div class="card" style="align-self:start"><div class="card-h"><h3>Glossary</h3></div><div class="card-b" style="max-height:900px;overflow:auto">
          ${[...new Map(Object.values(GLOSSARY).map((g) => [g[0], g])).values()].sort((a, b) => a[0].localeCompare(b[0])).map(([t, d]) => `<p style="margin:0 0 10px"><b>${esc(t)}</b><br><span class="muted">${esc(d)}</span></p>`).join('')}</div></div></div>`;
    const q = el.querySelector('#q');
    q.oninput = () => { const s = q.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      el.querySelectorAll('.help-topic').forEach((d) => { const t = HELP_TOPICS.find((x) => 'h-' + x.id === d.id);
        const hay = (t.title + ' ' + t.keys + ' ' + t.steps.join(' ')).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        const hit = !s || s.split(/\s+/).every((w) => hay.includes(w)); d.style.display = hit ? '' : 'none'; d.open = !!s && hit; }); };
    el.querySelectorAll('[data-jump]').forEach((a) => a.onclick = () => { const d = el.querySelector('#h-' + a.dataset.jump); d.open = true; });
    el.querySelector('#pr').onclick = () => App.printHTML(`<h1>Kauai Energy ERP — How-To Guide</h1>` + HELP_TOPICS.map((t) => `<h3 style="margin-top:16px">${esc(t.title)} <span style="font-weight:400;color:#5f706d">(${esc(t.roles)})</span></h3><ol>${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`).join(''), 'Kauai Energy ERP How-To Guide');
    if (location.hash) { const d = el.querySelector(location.hash); if (d) d.open = true; }
  }
  App.init({ page: 'help', title: 'How-To Guide', group: 'System', render });
})();
