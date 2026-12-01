/* Settings (manager) — editable planning & tax parameters, item master, users/roles, reference data, demo utilities. */
(function () {
  const { fmt, esc, badge } = App;
  async function render(el) {
    const [profiles, map] = await Promise.all([App.select('profiles', (q) => q.order('role')), App.select('user_role_map', (q) => q.order('role'))]);
    const r = App.refs;
    el.innerHTML = `
      <div class="page-head"><div><h1>Settings</h1><p>Values here drive calculations across the system — change one and the POS tax, EOQ, reorder points, periodic review and backorder dates update for every user immediately.</p></div></div>
      <div class="grid g2">
        <div class="card"><div class="card-h"><h3>Planning &amp; tax parameters</h3><span class="badge b-teal">used live</span></div><div class="card-b flush"><table class="t">
          ${r.settingsRows.map((s) => `<tr><td><b>${esc(s.label)}</b><div class="small muted">${esc(s.help || '')}</div></td>
            <td style="width:190px"><div class="row" style="flex-wrap:nowrap"><input type="number" step="any" min="0" value="${Number(s.value)}" data-key="${s.key}" style="width:90px"><span class="small muted">${esc(s.unit || '')}</span></div></td>
            <td><button class="btn sm" data-save="${s.key}">Save</button></td></tr>`).join('')}</table></div></div>
        <div class="stack">
          <div class="card"><div class="card-h"><h3>Users &amp; roles</h3></div><div class="card-b flush scroll-y" style="max-height:300px"><table class="t compact"><thead><tr><th>Login email</th><th>Role</th><th>Linked</th></tr></thead><tbody>
            ${map.map((m) => { const p = profiles.find((x) => (x.email || '').toLowerCase() === m.email.toLowerCase()); return `<tr><td class="small">${esc(m.email)}</td><td>${badge(m.role === 'customer' ? 'PORTAL' : 'SO', m.role)}${m.customer_id ? ` <span class="small muted">${esc(r.cust[m.customer_id]?.name || '')}</span>` : ''}</td><td>${p ? '<span class="badge b-green">account active</span>' : '<span class="badge b-gray">no login yet</span>'}</td></tr>`; }).join('')}</tbody></table></div>
            <div class="card-b small muted">Create logins in Supabase → Authentication → Users (or run <code>sql/users.sql</code>). The role is applied automatically from this map.</div></div>
          <div class="card"><div class="card-h"><h3>Demo data utilities</h3></div><div class="card-b"><p class="muted small" style="margin-top:0">The seeded sales history ends on the day <code>seed.sql</code> ran. Run this the night before the demo so the last 7 months of history reach today (same deterministic generator).</p>
            <button class="btn" id="ext">${App.icon('refresh')} Extend sales history to today</button></div></div>
        </div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Item master (${r.items.length} items)</h3><span class="muted small">click Edit to change price, standard cost, production lead time or supplier</span></div>
        <div class="card-b flush table-wrap scroll-y"><table class="t compact"><thead><tr><th>Barcode</th><th>Item</th><th>Type</th><th>UoM</th><th class="num">Price</th><th class="num">Std cost</th><th>Supplier</th><th class="num">Lead time</th><th></th></tr></thead><tbody>
        ${r.items.map((i) => `<tr><td class="mono">${esc(i.barcode)}</td><td>${esc(i.name)}</td><td>${badge(i.item_type === 'component' ? 'HISTORY' : 'SO', i.item_type)}</td><td>${esc(i.uom)}</td>
          <td class="num">${i.price ? fmt.money(i.price) : '—'}</td><td class="num">${fmt.money(i.std_cost, 4)}</td><td class="small">${esc(r.sup[i.supplier_id]?.name || 'Made in-house')}</td>
          <td class="num">${i.supplier_id ? r.sup[i.supplier_id].lead_time_days + ' d <span class="small muted">(supplier)</span>' : i.lead_time_days + ' d'}</td><td><button class="btn sm ghost" data-item="${i.id}">Edit</button></td></tr>`).join('')}</tbody></table></div></div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-h"><h3>Locations</h3></div><div class="card-b flush"><table class="t compact"><tbody>${r.locations.map((l) => `<tr><td class="mono">${esc(l.code)}</td><td>${esc(l.name)}</td><td>${esc(l.city)}, ${esc(l.state)}</td><td>${badge(l.loc_type === 'plant' ? 'in_progress' : 'received', l.loc_type === 'plant' ? 'Production plant' : 'Distribution center')}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card"><div class="card-h"><h3>Reason codes</h3></div><div class="card-b flush scroll-y" style="max-height:300px"><table class="t compact"><tbody>${r.reasons.map((x) => `<tr><td class="mono small">${esc(x.code)}</td><td>${esc(x.label)}</td><td>${badge('HISTORY', x.category)}</td></tr>`).join('')}</tbody></table></div></div></div>`;
    el.querySelectorAll('[data-save]').forEach((b) => b.onclick = async () => {
      const k = b.dataset.save, v = Number(el.querySelector(`[data-key="${k}"]`).value);
      await App.rpc('update_setting', { p_key: k, p_value: v }); await App.loadRefs(); App.toast(`Saved — ${esc(App.refs.settingsRows.find((s) => s.key === k).label)} = ${v}`);
    });
    el.querySelector('#ext').onclick = async (e) => { e.target.disabled = true; try { const n = await App.rpc('extend_sales_history'); App.toast(n ? `Added ${n} history orders through today` : 'History is already up to date'); } finally { e.target.disabled = false; } };
    el.querySelectorAll('[data-item]').forEach((b) => b.onclick = () => {
      const i = r.item[b.dataset.item];
      App.modal({ title: `Edit ${esc(i.name)}`, body: `<div class="form-grid">
        <label class="f">Sell price<input id="p" type="number" step="0.01" value="${i.price}"></label><label class="f">Standard cost<input id="c" type="number" step="0.0001" value="${i.std_cost}"></label>
        <label class="f">Production lead time (made items)<input id="l" type="number" min="0" value="${i.lead_time_days}"></label>
        <label class="f">Supplier<select id="s"><option value="">Made in-house</option>${App.opts(r.suppliers, 'id', 'name', i.supplier_id)}</select></label></div>
        <p class="muted small">Inventory is valued at weighted-average cost from actual receipts; standard cost is used for new POs and as a fallback.</p>`,
        actions: [{ label: 'Cancel' }, { label: 'Save item', cls: 'primary', onClick: async (c, m) => {
          await App.rpc('update_item', { p_id: i.id, p_price: Number(m.querySelector('#p').value), p_std_cost: Number(m.querySelector('#c').value), p_lead_time: Number(m.querySelector('#l').value), p_supplier: Number(m.querySelector('#s').value) || null });
          await App.loadRefs(); c(); App.toast('Item saved'); render(el);
        } }] });
    });
  }
  App.init({ page: 'settings', title: 'Settings', group: 'System', render, realtime: ['settings'] });
})();
