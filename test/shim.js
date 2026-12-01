/* LOCAL TEST ONLY — stands in for supabase-js (CDN is unreachable in the test sandbox).
   Implements the subset of the client API the app uses, against test/server.py. */
(function () {
  const user = () => localStorage.getItem('mock_user');
  const post = async (path, body) => {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': user() || '' }, body: JSON.stringify(body) });
    const j = await r.json(); return r.ok ? { data: j, error: null } : { data: null, error: j };
  };
  class Q {
    constructor(t) { this.b = { table: t, filters: [], order: [] }; this.mode = 'many'; }
    select(c) { this.b.select = c; return this; }
    eq(c, v) { this.b.filters.push(['eq', c, v]); return this; } neq(c, v) { this.b.filters.push(['neq', c, v]); return this; }
    in(c, v) { this.b.filters.push(['in', c, v]); return this; } gt(c, v) { this.b.filters.push(['gt', c, v]); return this; }
    gte(c, v) { this.b.filters.push(['gte', c, v]); return this; } lt(c, v) { this.b.filters.push(['lt', c, v]); return this; }
    lte(c, v) { this.b.filters.push(['lte', c, v]); return this; }
    order(c, o) { this.b.order.push([c, !o || o.ascending !== false]); return this; }
    limit(n) { this.b.limit = n; return this; }
    single() { this.mode = 'single'; return this; } maybeSingle() { this.mode = 'maybe'; return this; }
    then(res, rej) {
      return post('/mock/query', this.b).then((r) => {
        if (r.error || this.mode === 'many') return r;
        if (this.mode === 'single' && r.data.length !== 1) return { data: null, error: { message: 'expected one row' } };
        return { data: r.data[0] || null, error: null };
      }).then(res, rej);
    }
  }
  window.__rt = [];
  window.__rtFire = (table) => window.__rt.filter((h) => h.table === table).forEach((h) => h.cb({ table, eventType: 'UPDATE' }));
  window.supabase = {
    createClient() {
      return {
        auth: {
          async getSession() { return { data: { session: user() ? { user: { email: user() } } : null } }; },
          async signInWithPassword({ email }) { const r = await post('/mock/login', { email }); if (r.error) return { error: r.error }; localStorage.setItem('mock_user', email); return { data: {}, error: null }; },
          async signOut() { localStorage.removeItem('mock_user'); return {}; }
        },
        from: (t) => new Q(t),
        rpc: (fn, args) => post('/mock/rpc', { fn, args }),
        channel() { const ch = { on(_e, f, cb) { window.__rt.push({ table: f.table, cb }); return ch; }, subscribe(cb) { cb && cb('SUBSCRIBED'); return ch; } }; return ch; }
      };
    }
  };
})();
