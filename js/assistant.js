/* "Ask Mr. Right" — ERP assistant. Answers questions from LIVE database data (sales, orders, stock, reorder points,
   MRP, purchasing, suppliers, production, returns, finance, products, customers), explains ERP/MRP terms and gives
   step-by-step how-tos. Runs entirely in the browser on top of the same secure queries the pages use: no API key, no cost.

   Pipeline: normalize (accents, punctuation, typos) → strip greetings → detect concepts (synonyms + word stems)
   → pick up filters (item, location, customer, supplier, period) → route to an answer → otherwise a "did you mean" fallback. */
(function () {
  'use strict';
  let A, F, E; // App, fmt, esc (set on mount / init)

  // =====================================================================================
  // 1. NORMALIZATION
  // =====================================================================================
  const TYPOS = {
    invetory: 'inventory', inventroy: 'inventory', inventry: 'inventory', invintory: 'inventory', inventorys: 'inventory', invenotry: 'inventory',
    suplier: 'supplier', supplir: 'supplier', suppiler: 'supplier', supliers: 'suppliers', vender: 'vendor', venders: 'vendors',
    recieve: 'receive', recieved: 'received', reciept: 'receipt', reciepts: 'receipts', recive: 'receive',
    pruchase: 'purchase', purcahse: 'purchase', purchse: 'purchase', purchace: 'purchase',
    oders: 'orders', ordres: 'orders', orderes: 'orders', orers: 'orders', ordr: 'order', ordrs: 'orders',
    sals: 'sales', salse: 'sales', saels: 'sales', slaes: 'sales', revenu: 'revenue', revenew: 'revenue', reveune: 'revenue', revneue: 'revenue',
    prodution: 'production', producton: 'production', prodcution: 'production', poduction: 'production',
    forcast: 'forecast', forecaste: 'forecast', forcaste: 'forecast', forecst: 'forecast',
    finacials: 'financials', financals: 'financials', finanicals: 'financials', proffit: 'profit', profitt: 'profit', margine: 'margin',
    turnovr: 'turnover', trunover: 'turnover', reoder: 'reorder', reordr: 'reorder', recorder: 'reorder',
    custmer: 'customer', costumer: 'customer', costumers: 'customers', cusotmer: 'customer', custmers: 'customers',
    retuns: 'returns', retruns: 'returns', refunds: 'refunds', refnd: 'refund',
    flavour: 'flavor', flavours: 'flavors', flavr: 'flavor', falvor: 'flavor', flavros: 'flavors',
    pinapple: 'pineapple', pineaple: 'pineapple', pinaple: 'pineapple', bannana: 'banana', banan: 'banana', cocunut: 'coconut', coconot: 'coconut', cocnut: 'coconut',
    chicaco: 'chicago', chigago: 'chicago', austn: 'austin', miama: 'miami', seatle: 'seattle', seattel: 'seattle', pheonix: 'phoenix', phenix: 'phoenix', phonix: 'phoenix',
    walmrt: 'walmart', amazn: 'amazon', costo: 'costco', maverick: 'maverik', smiths: 'smith s', 'seven-eleven': '7 eleven', seveneleven: '7 eleven', '7-eleven': '7 eleven',
    eqo: 'eoq', saftey: 'safety', safty: 'safety', sefety: 'safety', quarenteen: 'quarantine', quarentine: 'quarantine',
    barcod: 'barcode', barcods: 'barcodes', lables: 'labels', lable: 'label', labells: 'labels', wrapps: 'wraps',
    dashbord: 'dashboard', dashbaord: 'dashboard', scorcard: 'scorecard', scorecards: 'scorecard', backorderd: 'backordered', bakorder: 'backorder',
    wat: 'what', wht: 'what', whats: 'what s', hw: 'how', hows: 'how s', howmany: 'how many', yday: 'yesterday', tmrw: 'tomorrow', thx: 'thanks',
    qtr: 'quarter', mnth: 'month', wk: 'week', wks: 'weeks', yr: 'year', ytd: 'ytd', mtd: 'mtd'
  };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, ' ').replace(/[^a-z0-9%&$#.\s-]/g, ' ').replace(/(\D)\.|\.(\D)/g, '$1 $2').replace(/\s+/g, ' ').trim();
  const stem = (w) => w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) + 'y' : w.length > 5 && /ing$/.test(w) ? w.slice(0, -3) : w.length > 4 && /ed$/.test(w) ? w.slice(0, -2)
    : w.length > 4 && /(ches|shes|xes|ses)$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w;
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2][j - 2] + 1 : 99);
    return d[a.length][b.length];
  }
  let VOCAB = null; // filled once from concept words + entity names, used to auto-correct typos
  function fixTypos(t) {
    return t.split(' ').map((w) => {
      if (TYPOS[w]) return TYPOS[w];
      if (w.length < 5 || /\d/.test(w) || !VOCAB || VOCAB.has(w) || VOCAB.has(stem(w))) return w;
      let best = null, bd = 9;
      for (const v of VOCAB) { if (v.length < 4) continue; const dd = lev(w, v); if (dd < bd) { bd = dd; best = v; } }
      return best && bd <= (w.length >= 8 ? 2 : 1) ? best : w;
    }).join(' ');
  }
  const GREET = /^((hi|hello|hey|heya|hiya|howdy|aloha|yo|sup|greetings|good (morning|afternoon|evening|day)|mr right|mr\.? right|hey there|hi there|okay|um|please|pls|quick question)\b[\s,!.:-]*)+/;
  const POLITE = /^((can|could|would|will) (you|u) (please )?(tell me|show me|give me|let me know|find|check|look up|pull up|get)?|please (tell me|show me|give me)?|i (want|need|would like) to know|tell me|show me|give me|let me know|do you know|i m wondering|i was wondering)\b\s*/;
  const ENDING = /\s*\b(please|pls|thanks|thank you|thx|mr right)\s*$/;

  // =====================================================================================
  // 2. CONCEPTS (synonyms → intents). Each entry: words (stems match too) and phrases (regex).
  // =====================================================================================
  const C = {
    order: { w: ['order', 'transaction', 'ticket', 'checkout', 'receipt'], p: [/# of orders|number of orders|order count|count of orders|purchases by customers|customer purchases/] },
    sales: { w: ['sale', 'sold', 'sell', 'selling', 'revenue', 'income', 'earning', 'turnover?'], p: [/how much (did|have|do) we (make|made|earn|bring|sell|take)|money (did we|we) (make|made)|money made|made money|top line|takings|\bgross\b|\bnet\b|average order|order value|\baov\b|basket size|ticket size/] },
    units: { w: ['unit', 'can', 'case', 'volume'], p: [/how many (cans|units|cases)/] },
    stock: { w: ['stock', 'inventory', 'on-hand', 'quantity', 'qty', 'left', 'available', 'availability', 'instock', 'supply', 'warehoused'], p: [/on hand|in stock|how (much|many) .*(do we have|we got|is there|are there|have we)|do we have|have left|how much .* left|stock level|stock on hand/] },
    low: { w: ['low', 'below', 'short', 'shortage', 'stockout', 'restock', 'replenish'], p: [/run(ning)? (out|low)|out of stock|below (the )?(reorder|rop)|need to (order|reorder|restock)|should (we|i) (order|reorder|buy)|what (should|do) (we|i) (order|reorder)|reorder now|low on|at risk/] },
    plan: { w: ['eoq', 'rop', 'safety', 'reorder', 'periodic', 'economic'], p: [/reorder point|safety stock|order quantity|order up to|periodic review|economic order|how much (should|do) (we|i) order|when (should|do) (we|i) (order|reorder)/] },
    supplier: { w: ['supplier', 'vendor', 'scorecard', 'scored', 'rating', 'manufacturer'], p: [/who do we buy|who supplies|where do we buy|buy from|keep watch replace|on time rate|fill rate/] },
    po: { w: ['po', 'pos', 'procurement', 'procure', 'purchasing', 'buying', 'inbound', 'delivery', 'deliveries', 'shipment', 'receiving'], p: [/purchase orders?|what to buy|what should we buy|need to buy|open pos?|incoming/] },
    payable: { w: ['payable', 'payables', 'owe', 'owed', 'bill', 'bills', 'invoice', 'invoices', 'pay', 'payment', 'ap'], p: [/accounts payable|amount owed|do we owe|due to suppliers/] },
    production: { w: ['production', 'produce', 'produced', 'batch', 'run', 'brew', 'brewed', 'canned', 'canning', 'output', 'manufacture', 'manufactured', 'wo', 'yield', 'scrap', 'rework'], p: [/work orders?|production orders?|cycle time|first pass|how much did we (make|produce|brew|can)/] },
    mrp: { w: ['mrp', 'explode', 'explosion', 'requirement'], p: [/material requirements?|net requirements?|planned orders?|what does mrp|component requirements/] },
    top: { w: ['top', 'best', 'popular', 'bestseller', 'bestselling', 'leading', 'favorite', 'favourite', 'winner', 'hot'], p: [/best sell|top sell|most popular|sells? (the )?most|selling (the )?most|top (\d+ )?(flavor|product|item|seller)|best performing|highest selling/] },
    worst: { w: ['worst', 'slowest', 'least', 'lowest', 'weakest', 'bottom'], p: [/sells? (the )?least|least popular|slow (moving|movers|sellers)|worst sell/] },
    pnl: { w: ['profit', 'margin', 'p&l', 'pnl', 'financial', 'financials', 'expense', 'cost', 'costs', 'cogs', 'loss', 'losses', 'earnings', 'bottom line'], p: [/profit (and|&) loss|income statement|gross margin|cost of goods|how profitable|are we (making money|profitable)/] },
    turnover: { w: ['turnover', 'turn', 'turns', 'valuation', 'worth'], p: [/days of (supply|inventory)|days on hand|inventory value|value of (our )?inventory|how much is (our )?inventory worth|inventory turns/] },
    returns: { w: ['return', 'returned', 'refund', 'refunded', 'damaged', 'damage', 'rma', 'exchange', 'exchanged', 'defect', 'defective', 'complaint'], p: [/quality (failure|issue)|sent back/] },
    forecast: { w: ['forecast', 'predict', 'prediction', 'projection', 'project', 'expect', 'expected', 'outlook', 'trend', 'demand', 'future'], p: [/next (week|month|4 weeks|few weeks)|going to sell|will (we )?sell/] },
    customer: { w: ['customer', 'client', 'account', 'retailer', 'buyer', 'store', 'shopper'], p: [/who buys|who are our customers|biggest (customer|account)|best customer/] },
    product: { w: ['product', 'flavor', 'drink', 'sku', 'catalog', 'menu', 'lineup', 'beverage', 'price', 'priced', 'cost of a can', 'ingredient', 'recipe', 'bom', 'pack', 'size'], p: [/what do we (sell|make|carry|offer)|what s in (the |our )?(?!stock)|what is in (the |our )?(?!stock)|made (of|from|with)|bill of material|pack size|how much (is|does|for) (a|an|one)|how much do(es)? .* cost|price of|nutrition/] },
    location: { w: ['location', 'dc', 'dcs', 'warehouse', 'warehouses', 'plant', 'site', 'facility', 'facilities', 'distribution', 'store'], p: [/distribution cent(er|re)s?|where are (our|the) (dcs|warehouses|locations)/] },
    users: { w: ['user', 'role', 'login', 'logins', 'permission', 'permissions', 'access', 'employee', 'staff', 'password', 'username'], p: [/who can (see|access|use|log ?in|sign ?in)|sign in as|log ?in as|who has access|log ?ins?\b|sign ?ins?\b/] },
    settings: { w: ['setting', 'settings', 'tax', 'parameter', 'config', 'configuration'], p: [/tax rate|ordering cost|holding cost|service level|review period|look ?back/] },
    dash: { w: ['dashboard', 'summary', 'overview', 'kpi', 'kpis', 'alert', 'alerts', 'snapshot', 'highlights', 'status'], p: [/how are we doing|how s business|how is business|what s happening|what is happening|anything (i|we) should know|state of|big picture/] },
    open: { w: ['open', 'pending', 'outstanding', 'unfulfilled', 'unshipped', 'backorder', 'backordered', 'backorders', 'waiting', 'current'], p: [/not (yet )?(shipped|fulfilled)/] },
    late: { w: ['late', 'overdue', 'delayed', 'behind', 'past due'], p: [/past due|running late|not on time/] },
    howto: { w: [], p: [/^(how (do|can|should|would) (i|we|you)|how to|where (do|can) (i|we)|where is|where are .* page|steps (to|for)|walk me through|show me how|teach me|instructions for|guide (to|for)|what are the steps|can i|is there a way to|help me (to )?)/] },
    define: { w: [], p: [/^(what (is|are|s|does)|whats|define|definition of|meaning of|explain|what do you mean by|tell me about|what does .* mean)\b|\bmean\b|\bstand for\b/] },
    about: { w: ['built', 'technology', 'tech', 'stack', 'supabase', 'github', 'claude', 'tool', 'tools', 'architecture'], p: [/who (built|made|created)|how (was|is) (this|it) built|about (this|the) (system|erp|app)|what (tools|tech)/] },
    company: { w: ['company', 'kauai', 'business', 'mission', 'brand'], p: [/who are we|what (does|is) (kauai|our company|the company)|what do we do/] },
    secret: { w: ['secret', 'hidden'], p: [/wright.*(menu|drink)|choose the wright|secret menu/] },
    labels: { w: ['label', 'labels', 'barcode', 'barcodes', 'wrap', 'wraps', 'sticker', 'scan', 'scanner', 'scanning'], p: [] },
    pos: { w: ['pos', 'register', 'checkout', 'cashier'], p: [/point of sale/] },
    thanks: { w: [], p: [/^(thanks|thank you|thx|ty|great|awesome|cool|perfect|nice|got it|ok thanks)\b/] }
  };
  function concepts(t) {
    const words = t.split(' '), stems = new Set(words.map(stem)), set = new Set(words);
    const out = {};
    for (const [k, c] of Object.entries(C)) {
      let s = 0;
      c.w.forEach((w) => { if (w.includes(' ')) { if (t.includes(w)) s += 2; } else if (set.has(w) || stems.has(stem(w))) s += 1; });
      c.p.forEach((re) => { if (re.test(t)) s += 2; });
      if (s) out[k] = s;
    }
    return out;
  }

  // =====================================================================================
  // 3. ENTITIES: item, location, customer, supplier (fuzzy)
  // =====================================================================================
  const ALIAS = { acai: '12345', 'açaí': '12345', berry: '12345', banana: '12346', coconut: '12347', coco: '12347', ocean: '12348', 'sea salt': '12348', pineapple: '12349', pine: '12349',
    variety: '12350', 'variety pack': '12350', '12 pack': '12350', '12pack': '12350', sampler: '12350', wright: '12351', 'choose the wright': '12351', chocolate: '12351', 'chocolate truffle': '12351' };
  const fuzzyHas = (t, name) => { // whole phrase or each token within 1 edit
    if (!name) return false; if (t.includes(name)) return true;
    const nw = name.split(' '), tw = t.split(' ');
    return nw.every((n) => n.length < 4 ? tw.includes(n) : tw.some((w) => w.length >= 4 && lev(w, n) <= (n.length >= 7 ? 2 : 1)));
  };
  function findItem(t, { allowComponents = true } = {}) {
    const items = (A.refs.items || []).filter((i) => allowComponents || i.item_type !== 'component').slice().sort((a, b) => b.name.length - a.name.length);
    const customer = A.profile.role === 'customer';
    const ok = (i) => i && (!customer || !i.is_secret);
    const bc = t.match(/\b(123\d\d|200\d\d)\b/); if (bc) { const i = A.refs.byBarcode[bc[1]]; if (ok(i)) return i; }
    for (const i of items) { if (t.includes(norm(i.name)) && ok(i)) return i; }
    // component phrases like "can lids", "caffeine", "citric acid", "label sleeve pineapple"
    for (const i of items) { if (i.item_type === 'component' && fuzzyHas(t, norm(i.name).replace(/\(.*?\)/g, '').trim()) && ok(i)) return i; }
    const comp = /\b(flavor|flavoring|label|sleeve|carton|case|can lid|lid|water|sugar|acid|caffeine|vitamin|premix|amino)\b/.test(t);
    for (const [k, bcode] of Object.entries(ALIAS).sort((a, b) => b[0].length - a[0].length)) {
      if (new RegExp('\\b' + k + '\\b').test(t) || (k.length >= 6 && t.split(' ').some((w) => w.length >= 5 && lev(w, k) <= 1))) {
        if (comp && allowComponents) { // "pineapple flavoring", "label sleeve - banana"
          const c = items.find((i) => i.item_type === 'component' && norm(i.name).includes(k.split(' ')[0]) && t.split(' ').some((w) => norm(i.name).includes(w) && w.length > 3 && w !== k));
          if (c) return c;
        }
        const i = A.refs.byBarcode[bcode]; if (ok(i)) return i;
      }
    }
    for (const i of items) { const first = norm(i.name).split(' ')[0]; if (first.length > 4 && new RegExp('\\b' + first + '\\b').test(t) && ok(i)) return i; }
    return null;
  }
  function findLoc(t) {
    const locs = A.refs.locations || [];
    for (const l of locs) {
      const city = norm(l.city), code = l.code.toLowerCase();
      if (new RegExp('\\b' + city + '\\b').test(t) || new RegExp('\\b' + code + '\\b').test(t) && !(code === 'sea' && /\bsea (salt|mineral)/.test(t))) return l;
      if (t.split(' ').some((w) => w.length >= 5 && lev(w, city) <= 1)) return l;
    }
    if (/\b(the )?plant\b|\bfactory\b|\bphx\b/.test(t)) return locs.find((l) => l.loc_type === 'plant') || null;
    return null;
  }
  const CUST_ALIAS = { '7 eleven': '7-eleven', '7eleven': '7-eleven', 'seven eleven': '7-eleven', 'whole foods': 'whole foods', wholefoods: 'whole foods', 'circle k': 'circle k', circlek: 'circle k', 'smith s': 'smith', smiths: 'smith', walmart: 'walmart', amazon: 'amazon', costco: 'costco', target: 'target', kroger: 'kroger', maverik: 'maverik' };
  function findCustomer(t) {
    const cs = A.refs.customers || [];
    for (const c of cs) { if (t.includes(norm(c.name))) return c; }
    for (const [k, v] of Object.entries(CUST_ALIAS)) if (new RegExp('\\b' + k + '\\b').test(t)) { const c = cs.find((x) => norm(x.name).includes(v)); if (c) return c; }
    for (const c of cs) { const n = norm(c.name).split(' ')[0]; if (n.length >= 5 && t.split(' ').some((w) => w.length >= 5 && lev(w, n) <= 1)) return c; }
    return null;
  }
  function findSupplier(t) {
    const ss = A.refs.suppliers || [];
    for (const s of ss) { const n = norm(s.name); if (t.includes(n) || t.includes(n.split(' ').slice(0, 2).join(' '))) return s; }
    for (const s of ss) { const f = norm(s.name).split(' ')[0]; if (f.length >= 5 && (new RegExp('\\b' + f + '\\b').test(t) || t.split(' ').some((w) => w.length >= 5 && lev(w, f) <= 1))) return s; }
    return null;
  }

  // =====================================================================================
  // 4. TIME PERIODS (business calendar; always reported back with exact dates)
  // =====================================================================================
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const MABBR = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const ymd = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
  const parts = (s) => s.split('-').map(Number);
  const fmtD = (s, year) => { const [y, m, d] = parts(s); return `${MABBR[m - 1][0].toUpperCase() + MABBR[m - 1].slice(1)} ${d}${year ? ', ' + y : ''}`; };
  const rangeTxt = (s, e) => s === e ? fmtD(s, true) : parts(s)[0] === parts(e)[0] ? `${fmtD(s)} – ${fmtD(e, true)}` : `${fmtD(s, true)} – ${fmtD(e, true)}`;
  function period(t, def = 'last30') {
    const d = A.today(), [Y, M, D] = parts(d);
    const mk = (s, e, label, explicit = true) => ({ s, e: e > d ? d : e, label, explicit, txt: rangeTxt(s, e > d ? d : e) });
    const dow = (new Date(Date.UTC(Y, M - 1, D)).getUTCDay() + 6) % 7; // Monday = 0
    let m;
    if (/\btoday\b|\bso far today\b|\bthis morning\b|\btonight\b/.test(t)) return mk(d, d, 'today');
    if (/\byesterday\b/.test(t)) { const y = A.addDays(d, -1); return mk(y, y, 'yesterday'); }
    if ((m = t.match(/\b(last|past|previous|prior|trailing) (\d{1,3}) (day|week|month|year)s?\b/))) {
      const n = +m[2], days = { day: 1, week: 7, month: 30, year: 365 }[m[3]] * n; return mk(A.addDays(d, -(days - 1)), d, `the last ${n} ${m[3]}${n > 1 ? 's' : ''}`);
    }
    if ((m = t.match(/\b(\d{1,3}) (day|week|month)s?\b/)) && /\b(last|past|over|in|for|previous)\b/.test(t)) {
      const n = +m[1], days = { day: 1, week: 7, month: 30 }[m[2]] * n; return mk(A.addDays(d, -(days - 1)), d, `the last ${n} ${m[2]}${n > 1 ? 's' : ''}`);
    }
    if (/\b(this|current) week\b|\bweek to date\b|\bwtd\b|\bso far this week\b/.test(t)) return mk(A.addDays(d, -dow), d, 'this week');
    if (/\b(last|previous|prior) week\b/.test(t)) { const s = A.addDays(d, -dow - 7); return mk(s, A.addDays(s, 6), 'last week'); }
    if (/\b(past|trailing) (week|7 days)\b/.test(t)) return mk(A.addDays(d, -6), d, 'the last 7 days');
    if (/\b(this|current) month\b|\bmonth to date\b|\bmtd\b|\bso far this month\b/.test(t)) return mk(ymd(Y, M - 1, 1), d, 'this month');
    if (/\b(last|previous|prior) month\b/.test(t)) return mk(ymd(Y, M - 2, 1), ymd(Y, M - 1, 0), 'last month');
    if (/\b(past|trailing) month\b/.test(t)) return mk(A.addDays(d, -29), d, 'the last 30 days');
    const q0 = Math.floor((M - 1) / 3) * 3;
    if (/\b(this|current) quarter\b|\bquarter to date\b|\bqtd\b/.test(t)) return mk(ymd(Y, q0, 1), d, `this quarter (Q${q0 / 3 + 1})`);
    if (/\b(last|previous|prior) quarter\b/.test(t)) { const s = ymd(Y, q0 - 3, 1); const [sy, sm] = parts(s); return mk(s, ymd(Y, q0, 0), `last quarter (Q${(sm - 1) / 3 + 1} ${sy})`); }
    if ((m = t.match(/\bq([1-4])\b/))) { const qs = (+m[1] - 1) * 3; const yr = qs > M - 1 ? Y - 1 : Y; return mk(ymd(yr, qs, 1), ymd(yr, qs + 3, 0), `Q${m[1]} ${yr}`); }
    if (/\b(this|current) year\b|\byear to date\b|\bytd\b|\bso far this year\b/.test(t)) return mk(ymd(Y, 0, 1), d, 'year to date');
    if (/\b(last|previous|prior) year\b/.test(t)) return mk(ymd(Y - 1, 0, 1), ymd(Y - 1, 11, 31), 'last year');
    if (/\b(past|trailing) year\b|\blast 12 months\b/.test(t)) return mk(A.addDays(d, -364), d, 'the last 12 months');
    if (/\ball time\b|\bever\b|\bsince (go ?live|the start|launch|we started)\b|\ball history\b|\bin total\b|\boverall\b/.test(t)) return mk('2020-01-01', d, 'all history');
    for (let i = 0; i < 12; i++) {
      const re = new RegExp(`\\b(${MONTHS[i]}|${MABBR[i]}${i === 4 ? '(?!\\w)' : ''})\\b(?:\\s+(\\d{4}))?`);
      if ((m = t.match(re)) && !(MABBR[i] === 'may' && !/\bin may\b|\bmay (sales|orders|\d{4})\b|\bduring may\b|\bfor may\b|^may\b/.test(t))) {
        let yr = m[2] ? +m[2] : (i + 1 > M ? Y - 1 : Y);
        return mk(ymd(yr, i, 1), ymd(yr, i + 1, 0), `${MONTHS[i][0].toUpperCase() + MONTHS[i].slice(1)} ${yr}`);
      }
    }
    if (/\bweek\b|\bweekly\b/.test(t)) return mk(A.addDays(d, -6), d, 'the last 7 days');
    if (/\bmonth\b|\bmonthly\b/.test(t)) return mk(ymd(Y, M - 1, 1), d, 'this month');
    if (/\bquarter\b/.test(t)) return mk(ymd(Y, q0, 1), d, `this quarter (Q${q0 / 3 + 1})`);
    if (/\byear\b|\bannual\b/.test(t)) return mk(ymd(Y, 0, 1), d, 'year to date');
    const defs = { today: [d, d, 'today'], last30: [A.addDays(d, -29), d, 'the last 30 days'], last90: [A.addDays(d, -89), d, 'the last 90 days'], all: ['2020-01-01', d, 'all history'] };
    const [s, e, label] = defs[def]; return Object.assign(mk(s, e, label), { explicit: false });
  }
  const periodHead = (p) => `<span class="kai-range">${E(p.label)} · ${E(p.txt)}</span>`;

  // =====================================================================================
  // 5. HELPERS
  // =====================================================================================
  const table = (head, rows) => `<table class="t compact" style="margin-top:6px"><thead><tr>${head.map((h, i) => `<th class="${i ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const link = (href, label) => `<a href="${href}">${label} →</a>`;
  const foot = (...l) => `<div class="small" style="margin-top:4px">${l.join(' · ')}</div>`;
  const chips = (list) => `<div class="kai-chips">${list.map((s) => `<button class="kai-chip">${E(s)}</button>`).join('')}</div>`;
  const today = () => A.today();
  const isMgr = () => A.profile.role === 'manager';
  const sum = (rows, k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
  const plural = (n, w) => `${F.num(n)} ${w}${Number(n) === 1 ? '' : 's'}`;
  const tsEnd = (e) => A.addDays(e, 1); // exclusive upper bound for timestamps

  async function ordersInRange(p, { loc, customer } = {}) {
    let all = [], from = 0;
    for (;;) { // page through (PostgREST caps responses at 1000 rows)
      const rows = await A.select('v_sales_orders', (q) => {
        q = q.gte('order_date', p.s).lt('order_date', tsEnd(p.e)).neq('status', 'cancelled');
        if (loc) q = q.eq('location_id', loc.id); if (customer) q = q.eq('customer_id', customer.id);
        q = q.order('order_date'); return q.range ? q.range(from, from + 999) : q.limit(1000);
      }, { quiet: true });
      all = all.concat(rows); if (rows.length < 1000 || !rows.length || from > 20000) break; from += 1000;
    }
    return all;
  }
  async function linesFor(orders) {
    const ids = orders.map((o) => o.id); let out = [];
    for (let i = 0; i < ids.length; i += 150) out = out.concat(await A.select('v_so_lines', (q) => q.in('so_id', ids.slice(i, i + 150)), { quiet: true }));
    const disc = Object.fromEntries(orders.map((o) => [o.id, Number(o.discount_pct || 0)]));
    out.forEach((l) => { l.net = (Number(l.qty_fulfilled) - Number(l.qty_returned)) * Number(l.unit_price) * (1 - disc[l.so_id] / 100); l.units = Number(l.qty_fulfilled) - Number(l.qty_returned); });
    return out;
  }

  // =====================================================================================
  // 6. ANSWERS
  // =====================================================================================
  // ---- sales & orders ----
  async function salesAnswer(t, cc) {
    const p = period(t, 'last30'), loc = findLoc(t), cust = findCustomer(t), item = findItem(t, { allowComponents: false });
    const byLoc = /\b(by|per|each|every|across|split by|broken down by|breakdown by) (dc|dcs|location|locations|warehouse|warehouses|site|store)\b|\bwhich (dc|location|warehouse)\b|\bby dc\b/.test(t);
    const byCust = /\b(by|per|each|every) (customer|client|account|retailer)s?\b|\bwhich (customer|client|account|retailer)\b|\btop customers?\b|\bbiggest (customer|account)s?\b|\bbest customers?\b/.test(t);
    const byProd = /\b(by|per|each|every) (product|item|flavor|sku|drink)s?\b|\bwhich (product|item|flavor|drink)\b/.test(t);
    const byTime = /\b(by|per|each|every) (day|week|month)\b|\bdaily\b|\bweekly\b|\bmonthly\b|\btrend\b|\bday by day\b|\bweek by week\b/.test(t);
    const wantAov = /average order|order value|\baov\b|basket|ticket size|per order/.test(t);
    const head = periodHead(p);
    if (byCust || (cust && !item)) {
      const rows = (await A.rpc('sales_by_customer', { p_start: p.s, p_end: p.e }, { quiet: true })).sort((a, b) => b.net_sales - a.net_sales);
      if (cust) {
        const r = rows.find((x) => norm(x.customer) === norm(cust.name));
        if (!r) return `${head}<br><b>${E(cust.name)}</b> had no shipped orders in this period.`;
        const rank = rows.indexOf(r) + 1;
        return `${head}<br><b>${E(cust.name)}</b>: ${F.money(r.net_sales)} net sales from ${plural(r.orders, 'order')} (${F.num(r.units)} units), average order ${F.money(r.net_sales / Math.max(r.orders, 1))}. Rank <b>#${rank}</b> of ${rows.length} customers.` + foot(link('reports.html', 'Manager Reports'));
      }
      return `${head}<br>Sales by customer:` + table(['Customer', 'Orders', 'Units', 'Net sales'], rows.slice(0, 12).map((r) => [E(r.customer), F.num(r.orders), F.num(r.units), F.money(r.net_sales, 0)])) + foot(link('reports.html', 'Manager Reports'));
    }
    if (byLoc) {
      const locs = A.refs.locations || [];
      const res = await Promise.all(locs.map((l) => A.rpc('sales_summary', { p_start: p.s, p_end: p.e, p_location: l.id }, { quiet: true })));
      const rows = locs.map((l, i) => ({ l, o: sum(res[i], 'orders'), u: sum(res[i], 'units'), n: sum(res[i], 'net_sales') })).sort((a, b) => b.n - a.n);
      return `${head}<br>Sales by location:` + table(['Location', 'Orders', 'Units', 'Net sales'], rows.map((r) => [E(r.l.name), F.num(r.o), F.num(r.u), F.money(r.n, 0)])) + `Best: <b>${E(rows[0].l.name)}</b>.` + foot(link('reports.html', 'Manager Reports'));
    }
    if (item || byProd || (loc && (cc.top || byProd))) {
      if (loc) { // item × location needs order lines
        const orders = await ordersInRange(p, { loc }); const lines = await linesFor(orders);
        const by = {}; lines.forEach((l) => { const k = l.item_name; by[k] = by[k] || { u: 0, n: 0, o: new Set() }; by[k].u += l.units; by[k].n += l.net; by[k].o.add(l.so_id); });
        if (item) { const r = by[item.name]; return `${head}<br><b>${E(item.name)}</b> at ${E(loc.name)}: ${r ? `<b>${F.num(r.u)}</b> ${E(item.uom)}s sold for ${F.money(r.n)} across ${plural(r.o.size, 'order')}.` : 'no sales in this period.'}` + foot(link('reports.html', 'Manager Reports')); }
        const list = Object.entries(by).sort((a, b) => b[1].n - a[1].n);
        return `${head}<br>Sales by product at <b>${E(loc.name)}</b>:` + table(['Product', 'Units', 'Net sales'], list.map(([n, v]) => [E(n), F.num(v.u), F.money(v.n, 0)])) + foot(link('reports.html', 'Manager Reports'));
      }
      const rows = await A.rpc('top_sellers', { p_start: p.s, p_end: p.e, p_limit: 50 }, { quiet: true });
      if (item) {
        const r = rows.find((x) => x.item_id === item.id), rank = rows.indexOf(r) + 1;
        if (!r) return `${head}<br><b>${E(item.name)}</b> had no sales in this period${item.is_secret ? ' (it is the secret-menu drink, sold only on request)' : ''}.`;
        return `${head}<br><b>${E(item.name)}</b>: <b>${F.num(r.units)}</b> ${E(item.uom)}s sold, ${F.money(r.net_sales)} net sales${isMgr() ? `, margin ${F.pct(r.margin_pct)}` : ''}. Rank <b>#${rank}</b> of ${rows.length} products.` + foot(link('reports.html', 'Manager Reports'));
      }
      return `${head}<br>Sales by product:` + table(['Product', 'Units', 'Net sales'].concat(isMgr() ? ['Margin'] : []), rows.map((r) => [E(r.item_name), F.num(r.units), F.money(r.net_sales, 0)].concat(isMgr() ? [F.pct(r.margin_pct)] : []))) + foot(link('reports.html', 'Manager Reports'));
    }
    const rows = await A.rpc('sales_summary', { p_start: p.s, p_end: p.e, p_location: loc ? loc.id : null }, { quiet: true });
    const ns = sum(rows, 'net_sales'), u = sum(rows, 'units'), o = sum(rows, 'orders'), cg = sum(rows, 'cogs');
    let html = `${head}<br>${loc ? `<b>${E(loc.name)}</b>: ` : ''}<b>${F.num(o)}</b> orders · <b>${F.money(ns)}</b> net sales · ${F.num(u)} units · average order <b>${F.money(o ? ns / o : 0)}</b>${isMgr() && ns ? ` · gross margin ${F.pct(100 * (ns - cg) / ns)}` : ''}.`;
    if (byTime && rows.length > 1) {
      const wk = /week/.test(t) || rows.length > 31; const by = {};
      rows.forEach((r) => { const k = wk ? A.addDays(r.day, -((new Date(r.day + 'T00:00:00Z').getUTCDay() + 6) % 7)) : r.day; by[k] = by[k] || { o: 0, n: 0, u: 0 }; by[k].o += Number(r.orders); by[k].n += Number(r.net_sales); by[k].u += Number(r.units); });
      html += table([wk ? 'Week of' : 'Day', 'Orders', 'Units', 'Net sales'], Object.entries(by).slice(-14).map(([k, v]) => [fmtD(k), F.num(v.o), F.num(v.u), F.money(v.n, 0)]));
    } else if (rows.length > 1 && !wantAov) {
      const best = rows.reduce((a, r) => (Number(r.net_sales) > Number(a.net_sales) ? r : a), rows[0]);
      html += `<div class="small muted">Best day: ${fmtD(best.day)} (${F.money(best.net_sales, 0)}). Daily average ${F.money(ns / rows.length, 0)}.</div>`;
    }
    if (!p.explicit) html += `<div class="small muted">Tip: add a period like "last month", "this week" or "in November".</div>`;
    return html + `<div class="small muted">Counts orders with shipped units (POS sales + fulfilled sales orders), net of discounts.</div>` + foot(link('reports.html', 'Manager Reports'));
  }
  async function topSellers(t, worst) {
    const p = period(t, 'last30'), loc = findLoc(t), n = Number((t.match(/\b(?:top|best|worst|bottom) (\d{1,2})\b/) || [])[1] || 5);
    let rows;
    if (loc) {
      const lines = await linesFor(await ordersInRange(p, { loc })); const by = {};
      lines.forEach((l) => { by[l.item_name] = by[l.item_name] || { item_name: l.item_name, units: 0, net_sales: 0 }; by[l.item_name].units += l.units; by[l.item_name].net_sales += l.net; });
      rows = Object.values(by).sort((a, b) => b.net_sales - a.net_sales);
    } else rows = await A.rpc('top_sellers', { p_start: p.s, p_end: p.e, p_limit: 50 }, { quiet: true });
    if (worst) rows = rows.slice().reverse();
    if (!rows.length) return `${periodHead(p)}<br>No sales${loc ? ' at ' + E(loc.name) : ''} in this period.`;
    return `${periodHead(p)}<br>${worst ? 'Slowest' : 'Top'} sellers${loc ? ' at <b>' + E(loc.name) + '</b>' : ''} by net sales:` + table(['#', 'Product', 'Units', 'Net sales'], rows.slice(0, n).map((r, i) => [i + 1, E(r.item_name), F.num(r.units), F.money(r.net_sales, 0)]).map((r) => [r[1], r[2], r[3]].map((c, j) => j === 0 ? `${r[0]}. ${c}` : c))) + foot(link('reports.html', 'Manager Reports'));
  }
  async function openOrders(t, cc) {
    const loc = findLoc(t), cust = findCustomer(t);
    let rows = await A.select('v_sales_orders', (q) => q.in('status', ['placed', 'backordered']).order('requested_date'), { quiet: true });
    if (loc) rows = rows.filter((r) => r.location_id === loc.id); if (cust) rows = rows.filter((r) => r.customer_id === cust.id);
    const late = rows.filter((r) => r.requested_date < today()), bo = rows.filter((r) => r.status === 'backordered');
    let list = rows, title = 'Open sales orders';
    if (/backorder/.test(t)) { list = bo; title = 'Backordered sales orders'; } else if (cc.late) { list = late; title = 'Sales orders past their requested date'; }
    const scope = `${loc ? ' at ' + E(loc.name) : ''}${cust ? ' for ' + E(cust.name) : ''}`;
    return `<b>${rows.length}</b> open sales orders${scope} worth ${F.money(sum(rows, 'total'), 0)} · <b>${bo.length}</b> backordered · <b>${late.length}</b> past requested date.` +
      (list.length ? `<div style="margin-top:6px"><b>${title}</b></div>` + table(['Order', 'Customer', 'Status', 'Due'], list.slice(0, 8).map((r) => [E(r.so_number), E(r.customer_name || 'Walk-in'), A.badge(r.status), `<span class="${r.requested_date < today() ? 'late' : ''}">${F.short(r.requested_date)}</span>`])) : `<div class="small muted">None ${title.toLowerCase()}.</div>`) +
      foot(link('sales-orders.html', 'Sales Orders'));
  }
  // ---- inventory & planning ----
  async function stock(item, loc) {
    if (A.profile.role === 'customer') {
      const rows = (await A.rpc('portal_catalog', {}, { quiet: true })).filter((r) => r.item_id === item.id && (!loc || r.location_id === loc.id));
      if (!rows.length) return `I couldn't find ${E(item.name)} in the catalog.`;
      return `<b>${E(item.name)}</b> available right now:` + table(['Location', 'Available'], rows.map((r) => [E(r.location_name), r.available > 0 ? F.num(r.available) : `out · back ${F.short(r.est_date)}`]));
    }
    const rows = await A.select('v_inventory', (q) => { q = q.eq('item_id', item.id); return loc ? q.eq('location_id', loc.id) : q; }, { quiet: true });
    const tot = rows.reduce((s, r) => s + Number(r.on_hand), 0);
    return `<b>${E(item.name)}</b>${loc ? ' at ' + E(loc.name) : ''}: <b>${F.num(tot, tot % 1 ? 1 : 0)} ${E(item.uom)}</b> on hand.` +
      table(['Location', 'On hand', 'Available', 'On order'], rows.map((r) => [E(r.location_name), F.num(r.on_hand, 1), r.available > 0 ? F.num(r.available, 1) : `<span class="late">${F.num(r.available, 0)}</span>`, F.num(r.on_order)])) +
      (rows.some((r) => r.available <= 0) ? `<div class="small muted">Out at: ${rows.filter((r) => r.available <= 0).map((r) => `${E(r.location_code)} (back ${F.short(r.est_date)}, ${E(r.est_source)})`).join('; ')}</div>` : '') + foot(link('inventory.html', 'Inventory'));
  }
  async function stockOverview(t) {
    const loc = findLoc(t), comps = /\bcomponent|ingredient|raw|material|supplies\b/.test(t);
    const rows = await A.select('v_inventory', (q) => { q = comps ? q.eq('item_type', 'component') : q.neq('item_type', 'component'); return loc ? q.eq('location_id', loc.id) : q; }, { quiet: true });
    const by = {}; rows.forEach((r) => { by[r.item_name] = by[r.item_name] || { oh: 0, av: 0, v: 0, uom: r.uom }; by[r.item_name].oh += Number(r.on_hand); by[r.item_name].av += Number(r.available); by[r.item_name].v += Number(r.value); });
    const list = Object.entries(by).sort((a, b) => b[1].v - a[1].v);
    return `${comps ? 'Component' : 'Finished-goods'} inventory${loc ? ' at <b>' + E(loc.name) + '</b>' : ' across all 5 locations'}: <b>${F.money(sum(Object.values(by), 'v'), 0)}</b> at weighted-average cost.` +
      table(['Item', 'On hand', 'Available', 'Value'], list.slice(0, 12).map(([n, v]) => [E(n), `${F.num(v.oh, v.oh % 1 ? 1 : 0)} <span class="muted small">${E(v.uom)}</span>`, F.num(v.av, v.av % 1 ? 1 : 0), F.money(v.v, 0)])) +
      foot(link('inventory.html', 'Inventory'), 'Ask "Açaí in Chicago" for one item');
  }
  async function stockouts(t) {
    const loc = findLoc(t);
    const rows = (await A.select('v_inventory', (q) => q.lte('available', 0).neq('item_type', 'component'), { quiet: true })).filter((r) => !loc || r.location_id === loc.id);
    if (!rows.length) return `No finished-goods stockouts${loc ? ' at ' + E(loc.name) : ''} right now. 🌴`;
    return `<b>${rows.length}</b> stockouts${loc ? ' at ' + E(loc.name) : ''} (available ≤ 0):` + table(['Item', 'Location', 'Back', 'Source'], rows.map((r) => [E(r.item_name), E(r.location_code), F.short(r.est_date), E(r.est_source || '')])) + foot(link('inventory.html', 'Inventory → Availability detail'));
  }
  async function planning(item) {
    const [p] = await A.select('v_item_planning', (q) => q.eq('item_id', item.id), { quiet: true });
    if (!p) return `No planning data for ${E(item.name)}.`;
    if (p.avg_daily <= 0) return `${E(item.name)} has no sales history yet, so EOQ and reorder point are 0. They'll appear once it sells.`;
    return `<b>${E(p.name)}</b> ordering rules:<div class="formula" style="margin-top:6px">d = ${F.num(p.avg_daily, 1)} ${E(p.uom)}/day · L = ${p.lead_time_days} d<br>
      Safety stock = d × ${F.num(p.ss_days)} days = <b>${F.num(p.safety_stock)}</b><br>
      ROP = d×L + SS = ${F.num(p.avg_daily, 1)}×${p.lead_time_days} + ${F.num(p.safety_stock)} = <b>${F.num(p.reorder_point)}</b><br>
      EOQ = √(2×${F.num(p.annual_demand)}×${p.ordering_cost} ÷ ${F.num(p.holding_cost_unit, 4)}) = <b>${F.num(p.eoq)}</b><br>
      Position ${F.num(p.inventory_position)} → ${p.below_rop ? `<b class="late">below ROP: order ${F.num(p.suggested_qty)} now</b>` : `order by <b>${F.date(p.order_by_date)}</b>`} · ${F.num(p.days_of_supply, 1)} days of supply</div>` + foot(link('planning.html', 'Reorder Planning'));
  }
  async function planningOverview(t) {
    const comps = /\bcomponent|ingredient|raw|material|purchased\b/.test(t), periodic = /periodic|review|order up to/.test(t);
    let rows = await A.select('v_item_planning', (q) => q.order('name'), { quiet: true });
    rows = rows.filter((r) => (comps ? r.item_type === 'component' : r.item_type !== 'component') && r.avg_daily > 0);
    const s = A.refs.settings || {};
    if (periodic) {
      const due = rows.filter((r) => Number(r.periodic_order_qty) > 0);
      return `Periodic review (every <b>${s.review_period_days || 14} days</b>): order up to d × (R + L) + safety stock. ${due.length} items need an order at this review:` + table(['Item', 'Order-up-to', 'Position', 'Order qty'], due.slice(0, 10).map((r) => [E(r.name), F.num(r.order_up_to), F.num(r.inventory_position), `<b>${F.num(r.periodic_order_qty)}</b>`])) + foot(link('planning.html', 'Reorder Planning → Periodic review'));
    }
    return `Reorder rules for ${comps ? 'purchased components' : 'finished goods'} (ordering cost S = $${s.ordering_cost || 75}, holding H = ${s.holding_cost_pct || 25}%/yr, safety stock ${s.safety_stock_days || 7} days):` +
      table(['Item', 'Safety stock', 'ROP', 'EOQ', 'Position'], rows.slice(0, 12).map((r) => [E(r.name) + (r.below_rop ? ' <span class="late">●</span>' : ''), F.num(r.safety_stock), F.num(r.reorder_point), F.num(r.eoq), F.num(r.inventory_position)])) +
      `<div class="small muted">● = below reorder point. Ask "EOQ for caffeine" for the full math.</div>` + foot(link('planning.html', 'Reorder Planning'));
  }
  async function lowStock(t) {
    const loc = findLoc(t);
    if (loc) {
      const rows = (await A.select('v_inventory', (q) => q.eq('location_id', loc.id).neq('item_type', 'component').order('available'), { quiet: true }));
      return `Lowest available stock at <b>${E(loc.name)}</b>:` + table(['Item', 'On hand', 'Available', 'On order'], rows.slice(0, 7).map((r) => [E(r.item_name), F.num(r.on_hand), r.available > 0 ? F.num(r.available) : `<span class="late">${F.num(r.available)}</span>`, F.num(r.on_order)])) + foot(link('inventory.html', 'Inventory'));
    }
    const rows = await A.select('v_item_planning', (q) => q.eq('below_rop', true).order('order_by_date'), { quiet: true });
    if (!rows.length) return 'Nothing is below its reorder point right now. 🌴';
    return `<b>${rows.length} items</b> are at or below their reorder point:` + table(['Item', 'Order qty', 'Order by', 'Source'], rows.map((p) => [E(p.name), F.num(p.suggested_qty), `<span class="${p.order_by_date <= today() ? 'late' : ''}">${F.short(p.order_by_date)}</span>`, E(p.is_made ? 'Production' : p.supplier_name || '')])) + foot(link('planning.html', 'Create the POs on Reorder Planning'));
  }
  async function turnover(t) {
    const p = period(t, 'last90');
    const v = await A.rpc('inventory_turnover', { p_start: p.s, p_end: p.e }, { quiet: true });
    return `${periodHead(p)}<br>Inventory value <b>${F.money(v.inventory_value, 0)}</b> (finished goods ${F.money(v.fg_value, 0)}, components ${F.money(v.component_value, 0)}). Turnover <b>${v.turnover}×</b> a year ≈ <b>${v.days_on_hand}</b> days of inventory.<div class="small muted">Turnover = annualized COGS ÷ inventory value at weighted-average cost.</div>` + foot(link('financials.html', 'Financials'));
  }
  // ---- purchasing & suppliers ----
  async function poStatus(t, cc) {
    const sup = findSupplier(t), item = findItem(t);
    let rows = await A.select('v_po_summary', (q) => q.order('order_date', { ascending: false }).limit(300), { quiet: true });
    if (sup) rows = rows.filter((r) => r.supplier_id === sup.id);
    if (item && item.supplier_id && !sup) rows = rows.filter((r) => r.supplier_id === item.supplier_id);
    const open = rows.filter((r) => ['sent', 'partial'].includes(r.status)), late = open.filter((r) => r.is_late_open);
    const cnt = (s) => rows.filter((r) => r.status === s).length;
    const list = cc.late ? late : open;
    return `${sup ? '<b>' + E(sup.name) + '</b>: ' : ''}<b>${open.length}</b> open purchase orders (${F.money(sum(open, 'value_ordered'), 0)}) · <b class="${late.length ? 'late' : ''}">${late.length} late</b> · ${cnt('received')} received · ${cnt('closed')} closed.` +
      (list.length ? table(['PO', 'Supplier', 'Expected', 'Status'], list.slice(0, 8).map((r) => [E(r.po_number), E(r.supplier_name), `<span class="${r.is_late_open ? 'late' : ''}">${F.short(r.expected_date)}${r.is_late_open ? ` (${A.daysBetween(r.expected_date, today())} d late)` : ''}</span>`, A.badge(r.status)])) : `<div class="small muted">${cc.late ? 'No late POs. 🎉' : 'No open POs.'}</div>`) + foot(link('purchasing.html', 'Purchase Orders'));
  }
  async function suppliers(t) {
    const rows = await A.select('v_supplier_scorecard', (q) => q.order('score'), { quiet: true });
    const s = findSupplier(t);
    if (s) {
      const r = rows.find((x) => x.supplier_id === s.id); if (!r) return `No scorecard for ${E(s.name)} yet.`;
      return `<b>${E(r.name)}</b> (${E(r.category || '')}) ${A.badge(r.rating)} score <b>${F.num(r.score, 1)}</b><br>Contact ${E(r.contact_name || '')} · ${E(r.email || '')} · ${E(r.phone || '')}<br>Quoted lead time <b>${r.quoted_lead_days} d</b> (actual avg ${F.num(r.avg_actual_lead_days, 1)} d) · terms <b>Net ${r.payment_terms_days}</b>` +
        table(['On-time', 'Fill rate', 'POs received', 'Owed', 'Overdue'], [[F.pct(r.on_time_pct, 0), F.pct(r.fill_rate_pct), F.num(r.pos_received), F.money(r.amount_owed, 0), F.money(r.amount_overdue, 0)]]) +
        `<div class="small muted">Supplies: ${E((A.refs.items || []).filter((i) => i.supplier_id === s.id).map((i) => i.name).join(', ') || '—')}</div>` + foot(link('suppliers.html', 'Scorecard'));
    }
    const want = /replace/.test(t) ? 'Replace' : /\bwatch\b/.test(t) ? 'Watch' : /\bkeep\b/.test(t) ? 'Keep' : null;
    const worst = rows[0];
    return (want ? `Suppliers rated <b>${want}</b>: ${rows.filter((r) => r.rating === want).map((r) => '<b>' + E(r.name) + '</b>').join(', ') || 'none'}.<br>` : `Supplier scorecard (worst first). <b>${E(worst.name)}</b> is the weakest (${E(worst.rating)}).`) +
      table(['Supplier', 'On-time', 'Fill', 'Lead act/quoted', 'Rating'], rows.map((r) => [E(r.name), F.pct(r.on_time_pct, 0), F.pct(r.fill_rate_pct), `${F.num(r.avg_actual_lead_days, 1)}/${r.quoted_lead_days} d`, A.badge(r.rating)])) +
      `<div class="small muted">Score = 45% on-time + 35% fill rate + 20% lead-time accuracy · Keep ≥ 90 · Watch 75–90 · Replace &lt; 75.</div>` + foot(link('suppliers.html', 'Scorecard'));
  }
  async function itemSupplier(item) {
    if (item.item_type !== 'component') {
      const bom = await A.select('v_bom', (q) => q.eq('parent_item_id', item.id), { quiet: true });
      return `<b>${E(item.name)}</b> is made in-house at Phoenix Plant from ${bom.length} components. Their suppliers:` + table(['Component', 'Supplier'], bom.map((b) => { const c = A.refs.byId ? A.refs.byId[b.component_item_id] : (A.refs.items || []).find((i) => i.id === b.component_item_id); const s = (A.refs.suppliers || []).find((x) => c && x.id === c.supplier_id); return [E(b.component_name), E(s ? s.name : '—')]; }));
    }
    const s = (A.refs.suppliers || []).find((x) => x.id === item.supplier_id);
    return s ? `<b>${E(item.name)}</b> is bought from <b>${E(s.name)}</b> (lead time ${s.lead_time_days} d, Net ${s.payment_terms_days}).` + foot(link('suppliers.html', 'Scorecard')) : `${E(item.name)} has no supplier on file.`;
  }
  async function payables(t) {
    const sup = findSupplier(t);
    let rows = await A.select('v_invoices', (q) => q.gt('balance', 0).order('due_date'), { quiet: true });
    if (sup) rows = rows.filter((r) => r.supplier_id === sup.id);
    const over = rows.filter((r) => r.due_date < today());
    return `We owe <b>${F.money(sum(rows, 'balance'))}</b>${sup ? ' to ' + E(sup.name) : ' to suppliers'} on ${plural(rows.length, 'open invoice')} · <b class="${over.length ? 'late' : ''}">${F.money(sum(over, 'balance'))}</b> overdue.` +
      table(['Invoice', 'Supplier', 'Due', 'Balance'], rows.slice(0, 8).map((r) => [E(r.invoice_number), E(r.supplier_name), `<span class="${r.due_date < today() ? 'late' : ''}">${F.short(r.due_date)}</span>`, F.money(r.balance, 0)])) + foot(link('suppliers.html', 'Suppliers → Payables'));
  }
  async function mrp(t) {
    const rows = await A.rpc('mrp_plan', { p_net_parents: /full mrp|net finished/.test(t), p_lot: /\beoq\b/.test(t) ? 'EOQ' : 'LFL' }, { quiet: true });
    const item = findItem(t);
    const by = {}; rows.filter((r) => r.item_type === 'component' && Number(r.planned_qty) > 0 && (!item || r.item_id === item.id)).forEach((r) => { (by[r.item_name] = by[r.item_name] || { q: 0, ob: r.order_by, u: r.uom, s: r.supplier_name }); by[r.item_name].q += Number(r.planned_qty); if (r.order_by < by[r.item_name].ob) by[r.item_name].ob = r.order_by; });
    const list = Object.entries(by);
    if (!list.length) return item ? `MRP shows no net requirement for <b>${E(item.name)}</b> in the next 4 weeks.` : 'MRP shows no net requirements: stock plus open POs cover all open sales orders for the next 4 weeks.';
    return `MRP (sales orders × BOM − on hand − open POs) says buy <b>${list.length} component${list.length > 1 ? 's' : ''}</b> in the next 4 weeks:` + table(['Component', 'Qty', 'Order by', 'Supplier'], list.map(([n, v]) => [E(n), `${F.num(v.q, v.q < 100 ? 1 : 0)} ${E(v.u)}`, `<span class="${v.ob < today() ? 'late' : ''}">${F.short(v.ob)}</span>`, E(v.s || '')])) + `<div class="small muted">Red = order-by date already passed (expedite).</div>` + foot(link('mrp.html', 'Open MRP to create the POs'));
  }
  // ---- production ----
  async function production(t) {
    const p = period(t, 'last30'), item = findItem(t, { allowComponents: false });
    const [r, wos, open] = await Promise.all([A.rpc('production_report', { p_start: p.s, p_end: p.e }, { quiet: true }),
      A.select('v_production', (q) => q.eq('status', 'completed').gte('completed_at', p.s).lt('completed_at', tsEnd(p.e)).order('completed_at', { ascending: false }), { quiet: true }),
      A.select('v_production', (q) => q.in('status', ['planned', 'in_progress']).order('due_at'), { quiet: true })]);
    if (item) {
      const mine = wos.filter((w) => w.item_id === item.id), good = sum(mine, 'qty_good') + sum(mine, 'qty_rework'), scrap = sum(mine, 'qty_scrap'), started = sum(mine, 'qty_planned');
      return `${periodHead(p)}<br><b>${E(item.name)}</b>: ${plural(mine.length, 'production order')} completed, <b>${F.num(good)}</b> good units, ${F.num(scrap)} scrapped (yield ${F.pct(started ? 100 * good / started : 0, 2)}).` +
        (mine.length ? table(['Order', 'Finished', 'Good', 'Scrap'], mine.slice(0, 6).map((w) => [E(w.wo_number), F.short(String(w.completed_at).slice(0, 10)), F.num(Number(w.qty_good) + Number(w.qty_rework)), F.num(w.qty_scrap)])) : '') + foot(link('production.html', 'Production Orders'));
    }
    const by = {}; wos.forEach((w) => { by[w.item_name] = (by[w.item_name] || 0) + Number(w.qty_good) + Number(w.qty_rework); });
    return `${periodHead(p)}<br><b>${F.num(r.orders_completed)}</b> production orders completed · <b>${F.num(sum(wos, 'qty_good') + sum(wos, 'qty_rework'))}</b> good units · yield <b>${F.pct(r.yield_pct, 2)}</b> · first-pass ${F.pct(r.first_pass_yield_pct, 2)} · scrap <b>${F.pct(r.scrap_rate_pct, 2)}</b> · avg cycle ${r.avg_cycle_hours} h · on-time ${F.pct(r.on_time_pct)}.` +
      (Object.keys(by).length ? table(['Product', 'Good units'], Object.entries(by).sort((a, b) => b[1] - a[1]).map(([n, q]) => [E(n), F.num(q)])) : '') +
      `<div class="small">${open.length ? `Open now: ${open.map((w) => `${E(w.wo_number)} ${E(w.item_name)} (${E(w.status.replace('_', ' '))})`).join(', ')}` : 'No open production orders.'}</div>` + foot(link('production.html', 'Production report'));
  }
  // ---- finance ----
  async function pnl(t) {
    if (!isMgr()) return 'Financial statements (P&L, margins, valuation) are for managers only. Sign in as a manager to see them.';
    const p = period(t, 'last30');
    const v = await A.rpc('pnl', { p_start: p.s, p_end: p.e }, { quiet: true });
    const asked = /\bcogs\b|cost of goods|expense|costs?\b/.test(t) && !/profit|margin|p&l|pnl/.test(t) ? 'cogs' : null;
    return `${periodHead(p)}<br>${asked ? `COGS: <b>${F.money(v.cogs)}</b> (${F.pct(v.net_sales ? 100 * v.cogs / v.net_sales : 0)} of net sales).` : `Gross margin <b>${F.money(v.gross_margin)} (${F.pct(v.gross_margin_pct)})</b> on ${F.money(v.net_sales)} net sales.`}` +
      table(['', 'Amount'], [['Gross sales', F.money(v.gross_sales)], ['− Discounts', F.money(v.discounts)], ['− Returns & allowances', F.money(v.returns)], ['<b>Net sales</b>', `<b>${F.money(v.net_sales)}</b>`], ['− COGS', F.money(v.cogs)], ['<b>Gross margin</b>', `<b>${F.money(v.gross_margin)}</b>`]].concat(v.inventory_adjustments != null ? [['− Inventory adjustments', F.money(v.inventory_adjustments)]] : [])) + foot(link('financials.html', 'Financials'));
  }
  async function returnsAnswer(t) {
    const p = period(t, 'last30'), cust = findCustomer(t);
    let rows = await A.select('v_returns', (q) => q.gte('created_at', p.s).lt('created_at', tsEnd(p.e)).order('created_at', { ascending: false }), { quiet: true });
    if (cust) rows = rows.filter((r) => r.customer_id === cust.id);
    const reasons = {}; rows.forEach((r) => String(r.reasons || '').split(/,\s*/).filter(Boolean).forEach((x) => (reasons[x] = (reasons[x] || 0) + 1)));
    const ex = rows.filter((r) => Number(r.exchange_amount) > 0).length;
    return `${periodHead(p)}<br><b>${rows.length}</b> returns/exchanges${cust ? ' for ' + E(cust.name) : ''} · refunds <b>${F.money(sum(rows, 'refund_amount'))}</b> · ${ex} exchanges.` +
      (Object.keys(reasons).length ? table(['Reason', 'Count'], Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => [E(k), v])) : '') +
      (rows.length ? `<div class="small muted">Latest: ${rows.slice(0, 3).map((r) => `${E(r.rma_number)} ${E(r.items || '')} (${E(r.customer_name || 'walk-in')})`).join('; ')}</div>` : '') +
      `<div class="small muted">Quality failures and transit damage go to quarantine; other returns go back on the shelf.</div>` + foot(link('returns.html', 'Returns & Exchanges'));
  }
  async function forecast(t) {
    const item = findItem(t, { allowComponents: false });
    const rows = await A.rpc('daily_item_sales', { p_item: item ? item.id : null, p_days: 56 }, { quiet: true });
    const wk = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => rows.slice(i * 7, i * 7 + 7).reduce((a, r) => a + Number(r.units), 0));
    const last4 = wk.slice(4).reduce((a, b) => a + b, 0) / 4, prev4 = wk.slice(0, 4).reduce((a, b) => a + b, 0) / 4, trend = prev4 ? 100 * (last4 - prev4) / prev4 : 0;
    return `Demand forecast for <b>${item ? E(item.name) : 'all products'}</b> (4-week moving average):<br>About <b>${F.num(last4)}</b> units per week for the next 4 weeks (≈ ${F.num(last4 * 4)} total). Trend vs the 4 weeks before: <b class="${trend < 0 ? 'late' : ''}">${trend >= 0 ? '+' : ''}${F.pct(trend)}</b>.` +
      table(['Week ending', 'Units'], wk.slice(4).map((u, i) => [fmtD(rows[Math.min((i + 4) * 7 + 6, rows.length - 1)].day), F.num(u)])) + foot(link('forecast.html', 'Forecast & What-If (weekday + seasonal model)'));
  }
  // ---- products, customers, company ----
  async function productInfo(t, item) {
    const cust = A.profile.role === 'customer';
    const ingredients = /\bwhat s in\b|\bwhat is in\b|ingredient|recipe|\bbom\b|bill of material|made (of|from|with)|component|contain|inside/.test(t);
    if (/\boriginal\b/.test(t) && !item) {
      const list = (A.refs.items || []).filter((i) => i.item_type !== 'component' && !(cust && i.is_secret)).map((i) => i.name);
      return `We don't have an "Original" flavor. Our line-up is: <b>${E(list.join(', '))}</b>. Ask "what's in Açaí" for a recipe.`;
    }
    if (item && ingredients && !cust) {
      const bom = await A.select('v_bom', (q) => q.eq('parent_item_id', item.id), { quiet: true });
      if (!bom.length) return `<b>${E(item.name)}</b> is a ${E(item.item_type)} item with no bill of material.`;
      return `<b>${E(item.name)}</b> bill of material (per 1 ${E(item.uom)}):` + table(['Component', 'Qty', 'Cost'], bom.map((b) => [E(b.component_name), `${F.num(b.qty_per, b.qty_per < 1 ? 4 : 0)} ${E(b.component_uom)}`, F.money(b.extended_cost, 4)])) + `<div class="small">Rolled-up material cost ≈ <b>${F.money(sum(bom, 'extended_cost'), 4)}</b> per ${E(item.uom)}.</div>` + foot(link('production.html', 'Production → Bills of material'));
    }
    if (item) {
      const sup = (A.refs.suppliers || []).find((s) => s.id === item.supplier_id);
      return `<b>${E(item.name)}</b> · barcode ${E(item.barcode)} · ${E(item.item_type === 'kit' ? 'variety pack' : item.item_type)}<br>Price <b>${F.money(item.price)}</b> per ${E(item.uom)}${!cust ? ` · standard cost ${F.money(item.std_cost, 4)}` : ''}${item.description ? '<br>' + E(item.description) : ''}${sup && !cust ? `<br>Supplier ${E(sup.name)} · lead time ${sup.lead_time_days} d` : !cust ? `<br>Made in-house · lead time ${item.lead_time_days} d` : ''}` +
        (item.barcode === '12350' && !cust ? '<div class="small muted">12-pack = 3 Açaí, 3 Pineapple, 2 Banana, 2 Coconut, 2 Ocean Water.</div>' : '');
    }
    const list = (A.refs.items || []).filter((i) => i.item_type !== 'component' && !(cust && i.is_secret));
    return `Kauai Energy makes <b>${list.filter((i) => i.item_type !== 'kit').length} energy drinks</b> (12 fl oz cans) plus a variety 12-pack:` + table(['Product', 'Barcode', 'Price'], list.map((i) => [E(i.name) + (i.is_secret ? ' 🤫' : ''), E(i.barcode), `${F.money(i.price)} / ${E(i.uom)}`])) +
      (cust ? '' : `<div class="small muted">Plus ${(A.refs.items || []).filter((i) => i.item_type === 'component').length} purchased components (cans, lids, water, flavorings, labels, cartons…). Ask "what's in Pineapple".</div>`);
  }
  async function customers(t) {
    const cust = findCustomer(t), cs = A.refs.customers || [], locName = (id) => ((A.refs.locations || []).find((l) => l.id === id) || {}).name || '—';
    if (cust) {
      const p = period(t, 'last90');
      const rows = await A.rpc('sales_by_customer', { p_start: p.s, p_end: p.e }, { quiet: true }); const r = rows.find((x) => norm(x.customer) === norm(cust.name));
      return `<b>${E(cust.name)}</b> (${E(cust.segment || '')}) · contact ${E(cust.contact_name || '')} ${E(cust.email || '')} · ships from <b>${E(locName(cust.home_location_id))}</b> · contract discount <b>${F.pct(cust.default_discount_pct)}</b><br>${periodHead(p)}: ${r ? `${F.money(r.net_sales)} net sales, ${plural(r.orders, 'order')}, ${F.num(r.units)} units.` : 'no shipped orders.'}` + foot(link('sales-orders.html', 'Sales Orders'));
    }
    return `We have <b>${cs.length} customers</b> (plus walk-in POS sales):` + table(['Customer', 'Segment', 'Home DC', 'Discount'], cs.map((c) => [E(c.name), E(c.segment || ''), E(locName(c.home_location_id)), F.pct(c.default_discount_pct)])) + `<div class="small muted">Ask "sales by customer last month" for rankings.</div>`;
  }
  async function locations(t) {
    const rows = await A.select('v_inventory', (q) => q.neq('item_type', 'component'), { quiet: true });
    const by = {}; rows.forEach((r) => { by[r.location_id] = by[r.location_id] || { u: 0, v: 0, out: 0 }; by[r.location_id].u += Number(r.on_hand); by[r.location_id].v += Number(r.value); if (r.available <= 0 && r.loc_type !== 'plant') by[r.location_id].out++; });
    return `We run <b>1 plant</b> and <b>4 distribution centers</b>:` + table(['Location', 'Type', 'FG units', 'FG value', 'Stockouts'], (A.refs.locations || []).map((l) => [`${E(l.name)} <span class="muted small">${E(l.code)}</span>`, E(l.loc_type === 'plant' ? 'Plant' : 'DC'), F.num((by[l.id] || {}).u || 0), F.money((by[l.id] || {}).v || 0, 0), (by[l.id] || {}).out || 0])) + `<div class="small muted">Drinks are made at Phoenix Plant and transferred to the DCs (2-day transfer).</div>` + foot(link('inventory.html', 'Inventory'));
  }
  async function users() {
    if (!isMgr()) return 'Roles: <b>Manager</b> (everything), <b>Cashier</b> (POS, sales orders, returns, inventory), <b>Warehouse</b> (inventory, purchasing, suppliers, planning, MRP), <b>Production</b> (production, MRP, inventory, planning) and <b>Customers</b> (portal only). A manager can see the full user list.';
    let rows = []; try { rows = await A.select('user_role_map', (q) => q.order('role'), { quiet: true }); } catch (e) { }
    return `Logins and roles (everyone shares the team password):` + table(['Email', 'Role'], rows.map((r) => [E(r.email), E(r.role)])) + `<div class="small muted">Managers see everything; customers only see the portal. Roles are enforced in the database (Row Level Security).</div>` + foot(link('settings.html', 'Settings → Users & roles'));
  }
  function settingsAnswer(t) {
    const s = A.refs.settingsRows || [];
    const pick = s.filter((x) => t.split(' ').some((w) => w.length > 3 && norm(x.label + ' ' + x.key).includes(stem(w))));
    const list = pick.length && pick.length < s.length ? pick : s;
    return `Current settings:` + table(['Setting', 'Value'], list.map((x) => [E(x.label), `${E(x.value)} ${E(x.unit || '')}`])) + `<div class="small muted">Managers change these on Settings; every calculation updates instantly.</div>` + foot(link('settings.html', 'Settings'));
  }
  async function docLookup(code) {
    const c = code.toUpperCase();
    if (/^(SO|POS|WEB|H)-/.test(c)) {
      const [o] = await A.select('v_sales_orders', (q) => q.eq('so_number', c), { quiet: true }); if (!o) return `I couldn't find order ${E(c)}.`;
      const lines = await A.select('v_so_lines', (q) => q.eq('so_id', o.id), { quiet: true });
      return `<b>${E(o.so_number)}</b> ${A.badge(o.status)} · ${E(o.customer_name || 'Walk-in')} · ${E(o.location_name)} · ordered ${F.short(String(o.order_date).slice(0, 10))}${o.requested_date ? ', due ' + F.short(o.requested_date) : ''} · total <b>${F.money(o.total)}</b>` + table(['Item', 'Qty', 'Shipped', 'Returned'], lines.map((l) => [E(l.item_name), F.num(l.qty), F.num(l.qty_fulfilled), F.num(l.qty_returned)])) + foot(link('sales-orders.html', 'Sales Orders'));
    }
    if (/^PO-/.test(c)) { const [p] = await A.select('v_po_summary', (q) => q.eq('po_number', c), { quiet: true }); if (!p) return `I couldn't find ${E(c)}.`; return `<b>${E(p.po_number)}</b> ${A.badge(p.status)} · ${E(p.supplier_name)} → ${E(p.location_name)} · ordered ${F.short(p.order_date)}, expected <b>${F.short(p.expected_date)}</b>${p.received_date ? ', received ' + F.short(p.received_date) : ''} · ${F.num(p.qty_received)} / ${F.num(p.qty_ordered)} received · ${F.money(p.value_ordered)}${p.is_late_open ? ' · <b class="late">late</b>' : ''}` + foot(link('purchasing.html', 'Purchase Orders')); }
    if (/^WO-/.test(c)) { const [w] = await A.select('v_production', (q) => q.eq('wo_number', c), { quiet: true }); if (!w) return `I couldn't find ${E(c)}.`; return `<b>${E(w.wo_number)}</b> ${A.badge(w.status)} · ${F.num(w.qty_planned)} × ${E(w.item_name)} at ${E(w.location_name)} · due ${F.dt(w.due_at)}${w.completed_at ? ` · good ${F.num(w.qty_good)}, rework ${F.num(w.qty_rework)}, scrap ${F.num(w.qty_scrap)} (yield ${F.pct(w.yield_pct, 2)})` : ''}` + foot(link('production.html', 'Production Orders')); }
    if (/^RMA-/.test(c)) { const [r] = await A.select('v_returns', (q) => q.eq('rma_number', c), { quiet: true }); if (!r) return `I couldn't find ${E(c)}.`; return `<b>${E(r.rma_number)}</b> ${E(r.return_type)} for ${E(r.so_number)} (${E(r.customer_name || 'walk-in')}) · ${E(r.items || '')} · reason ${E(r.reasons || '')} · refund ${F.money(r.refund_amount)}, exchange ${F.money(r.exchange_amount)}` + foot(link('returns.html', 'Returns')); }
    return null;
  }
  async function dashboard() {
    const k = await A.rpc('dashboard_kpis', {}, { quiet: true });
    return `Right now: <b>${F.money(k.today_sales)}</b> sales today (${k.today_orders} orders) · 30-day margin ${F.pct(k.margin_30d_pct)} · ${k.stockouts} stockouts · ${k.below_rop} below reorder point · ${k.late_pos} late POs · ${k.open_sos} open orders.` +
      (k.alerts.length ? `<div style="margin-top:6px"><b>Top alerts</b><ul style="margin:4px 0;padding-left:18px">${k.alerts.slice(0, 5).map((a) => `<li>${E(a.msg)}</li>`).join('')}</ul></div>` : '') + foot(link('dashboard.html', 'Executive Dashboard'));
  }
  const ABOUT = 'This mini-ERP was built by GSCM 401 Team 4 with <b>Claude Code</b> (AI coding), <b>Supabase</b> (Postgres database, logins, Realtime live updates and Row Level Security), <b>GitHub Pages</b> (hosting), <b>Chart.js</b>, <b>JsBarcode</b> and <b>html5-qrcode</b>. Every number is calculated from stored transactions.' + `<div class="small"><a href="about.html">About this System →</a></div>`;
  const COMPANY = '<b>Kauai Energy</b> makes island-flavored energy drinks (Açaí, Banana, Coconut, Ocean Water, Pineapple, plus a variety 12-pack) at its <b>Phoenix Plant</b> and ships them through <b>Chicago, Austin, Miami and Seattle</b> DCs to 10 retail customers such as Walmart, Costco and Amazon.';

  // ---- how-to & glossary ----
  const STOP = new Set(['how', 'the', 'can', 'and', 'for', 'what', 'where', 'you', 'does', 'into', 'do', 'i', 'we', 'a', 'an', 'to', 'is', 'in', 'on', 'of', 'my', 'our', 'it', 'me', 'with', 'should', 'would', 'please', 'way', 'there']);
  function howTo(t, min = 2) {
    let best = null, score = 0;
    const words = t.split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
    (window.HELP_TOPICS || []).forEach((h) => {
      const hay = norm(h.title + ' ' + h.keys).split(' ').map(stem); let s = 0;
      words.forEach((w) => { if (hay.includes(w)) s += w.length > 4 ? 2 : 1; else if (w.length > 4 && hay.some((x) => x.startsWith(w) || w.startsWith(x) && x.length > 3)) s += 1; });
      if (s > score) { score = s; best = h; }
    });
    if (!best || score < min) return null;
    return `<b>${E(best.title)}</b> <span class="muted small">(${E(best.roles)})</span><ol style="margin:6px 0;padding-left:18px">${best.steps.map((s) => `<li>${E(s)}</li>`).join('')}</ol>` + foot(link(best.page, 'Go there'), link('help.html#h-' + best.id, 'How-To Guide'));
  }
  function glossary(t) {
    const G = window.GLOSSARY || {};
    const keys = Object.keys(G).sort((a, b) => b.length - a.length);
    const k = keys.find((k) => new RegExp('\\b' + k.replace(/[&]/g, '\\&').replace(/ /g, '[\\s-]?') + '\\b').test(t));
    if (!k) return null;
    const [title, def] = G[k]; return `<b>${E(title)}</b><br>${E(def)}`;
  }

  // =====================================================================================
  // 7. ROUTER
  // =====================================================================================
  const DATA_CUE = /\b(below|low|say|says|buy|need|should|today|yesterday|this|last|how many|how much|which|our|we|us|current|currently|right now|left|do we|did we|are we|is our|at|in (chicago|austin|miami|seattle|phoenix))\b/;
  function prep(raw) {
    let t = norm(raw);
    const greetOnly = GREET.test(t) && !t.replace(GREET, '').trim();
    t = t.replace(GREET, '').replace(POLITE, '').replace(ENDING, '').replace(/^(and|also|so|then)\s+/, '').trim();
    t = fixTypos(t);
    return { t, greetOnly };
  }
  // returns [intentName, handler]
  function looseComponent(t) { // "cans", "lids", "labels" → a component
    const words = t.split(' ').filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);
    let best = null, bs = 0;
    (A.refs.items || []).filter((i) => i.item_type === 'component').forEach((i) => {
      const ns = norm(i.name).replace(/\(.*?\)/g, '').trim().split(' ');
      ns.forEach((n, k) => { if (n.length >= 3 && !/^\d|^oz$/.test(n) && words.includes(stem(n))) { const sc = k === ns.length - 1 ? 2 : 1; if (sc > bs) { bs = sc; best = i; } } });
    });
    return best;
  }
  function route(raw) {
    if (/^(thanks|thank you|thx|ty|great|awesome|cool|perfect|nice|got it|ok thanks)\b[\s!.]*$/.test(norm(raw))) return ['thanks', () => 'You\'re welcome! 🤙 Ask me anything else.'];
    const { t, greetOnly } = prep(raw);
    const role = A.profile.role;
    if (!t || greetOnly || /^(help|help me|menu|options|start|what can you do|what do you do|what can i ask( you)?|what can you help (me )?with|who are you|what are you|commands|examples?)$/.test(t)) return ['intro', () => intro()];
    const cc = concepts(t);
    if (cc.thanks && t.split(' ').length <= 4) return ['thanks', () => 'You\'re welcome! 🤙 Ask me anything else.'];
    if (cc.secret) return ['secret', () => role === 'customer'
      ? 'Shh… 🤫 Some menus aren\'t on the menu. Look closely at your pickup order box. The <i>Wright</i> choice is usually hiding in plain sight.'
      : 'The secret drink <b>Choose the Wright</b> (barcode 12351, $4.99, milk-chocolate truffle) is real. Customers unlock it from a hidden ✦ button in the portal\'s pickup-order box. Staff can sell it from POS like any product.'];
    const doc = t.match(/\b(so|pos|web|po|wo|rma|h)-?\s?(\d{3,7}(?:-\d+)?)\b/);
    if (doc && role !== 'customer') return ['document', () => docLookup(`${doc[1]}-${doc[2]}`)];
    const item = findItem(t), loc = findLoc(t);
    const isHow = cc.howto && !/^how (much|many|are|is|s|did|was|were|long|often|profitable)\b/.test(t);
    const isDefine = cc.define && !DATA_CUE.test(t) && !item;

    // ---- customers: catalog, availability, how to order (unchanged limits) ----
    if (role === 'customer') {
      if (isHow || /\border\b|\bpickup\b|\bbuy\b|\bpurchase\b/.test(t) && !item) { const h = howTo(t, 1); if (h) return ['howto', () => h]; }
      if (item && (cc.product || /\bprice|cost|how much is\b/.test(t)) && !cc.stock) return ['product', () => productInfo(t, item)];
      if (item) return ['stock', () => stock(item, loc)];
      if (cc.stock || /\bin stock\b/.test(t)) return ['stock', async () => {
        const rows = await A.rpc('portal_catalog', {}, { quiet: true });
        const by = {}; rows.filter((r) => !loc || r.location_id === loc.id).forEach((r) => (by[r.name] = (by[r.name] || 0) + Number(r.available)));
        return `Available ${loc ? 'at ' + E(loc.name) : 'across all locations'}:` + table(['Product', 'Available'], Object.entries(by).map(([n, q]) => [E(n), F.num(q)]));
      }];
      if (cc.product || /\bflavors?\b|\bwhat do you (sell|have|make)\b/.test(t)) return ['product', () => productInfo(t, null)];
      if (cc.location || loc) return ['stock', async () => {
        const rows = await A.rpc('portal_catalog', {}, { quiet: true });
        const by = {}; rows.filter((r) => !loc || r.location_id === loc.id).forEach((r) => (by[r.name] = (by[r.name] || 0) + Number(r.available)));
        return `Available ${loc ? 'at ' + E(loc.name) : 'across all locations'}:` + table(['Product', 'Available'], Object.entries(by).map(([n, q]) => [E(n), F.num(q)]));
      }];
      if (isDefine) { const g = glossary(t); if (g) return ['glossary', () => g]; }
      return ['fallback', () => `<div class="kai-fallback">🤔 I can help customers with stock, products and pickup orders. Try:</div>${chips(SUGGEST.customer)}`];
    }

    // ---- how-to and definitions first when clearly asked ----
    if (isHow) { const h = howTo(t); if (h) return ['howto', () => h]; }
    if (isDefine) {
      if (cc.about) return ['about', () => ABOUT];
      if (cc.company && !item) return ['company', () => COMPANY];
      const g = glossary(t); if (g) return ['glossary', () => g];
    }
    // ---- clear-cut phrasings that would otherwise collide ----
    const supName = findSupplier(t), custName = findCustomer(t);
    if (cc.settings && /\bsettings?\b|tax rate|ordering cost|holding cost|service level|review period|look ?back|transfer days/.test(t) && !cc.sales) return ['settings', () => settingsAnswer(t)];
    if (cc.users && !cc.sales && !cc.order) return ['users', () => users()];
    if (/\b(who|where) (do we|does|do|did we) (buy|get|order|source|purchase)|\bsupplier (for|of)\b|\bwho (supplies|makes|sells us)\b|\bbought from\b|\bsourced from\b|\bvendor (for|of)\b/.test(t)) {
      const it = item || looseComponent(t); if (it) return ['item-supplier', () => itemSupplier(it)];
    }
    if (supName && !cc.po && !cc.payable && !cc.late) return ['suppliers', () => suppliers(t)];
    if (custName && /\b(buy|bought|purchase|purchased|spend|spent|order|ordered|orders|sales|revenue|business)\b/.test(t) && !cc.open && !cc.returns) return ['sales', () => salesAnswer(t, cc)];
    if (cc.customer && /\b(biggest|best|top|largest|most valuable|highest)\b/.test(t)) return ['sales', () => salesAnswer(t + ' by customer', cc)];
    if (/\bwhat (flavors?|products?|drinks?|skus?)\b|\bwhat do we (sell|make|carry|offer)\b|\bwhich flavors\b|\bflavors do we\b|\bour (flavors|products|line ?up)\b/.test(t) && !item) return ['product', () => productInfo(t, null)];
    if (/\bwhat (locations|dcs|warehouses|sites)\b|\bwhere are (our|the) (dcs|warehouses|locations)\b|\blist (the |our )?(locations|dcs|warehouses)\b|\bhow many (locations|dcs|warehouses)\b/.test(t)) return ['locations', () => locations(t)];
    if (cc.forecast && /\bnext\b|\bwill\b|\bgoing to\b|\bexpect/.test(t) && !cc.po) return ['forecast', () => forecast(t)];
    // ---- product questions (ingredients, price, flavors, "Original") ----
    const ingredients = /\bwhat s in (?!stock)|\bwhat is in (?!stock)|ingredient|recipe|\bbom\b|bill of material|made (of|from|with)|contain/.test(t);
    if (/\boriginal\b/.test(t) && (cc.product || ingredients || /flavor|drink/.test(t)) && !item) return ['product', () => productInfo(t, null)];
    if (item && ingredients) return ['product', () => productInfo(t, item)];
    if (item && /\b(who|where) (do we|does|do) (buy|get|order|source)|\bsupplier (for|of)\b|\bwho (supplies|makes)\b|\bbought from\b|\bsourced from\b/.test(t)) return ['item-supplier', () => itemSupplier(item)];
    if (item && /\bprice\b|\bpriced\b|\bhow much (is|does|for) (a|an|one|the)\b|\bcost of (a|one)\b|\bbarcode (for|of)\b|\bwhat is the barcode\b|\bpack size\b/.test(t) && !cc.sales) return ['product', () => productInfo(t, item)];
    // ---- planning for an item ----
    if (item && cc.plan) return ['planning', () => planning(item)];
    if (item && cc.forecast) return ['forecast', () => forecast(t)];
    if (item && cc.production && !cc.stock && !(cc.sales || cc.top)) return ['production', () => production(t)];
    if (item && cc.mrp) return ['mrp', () => mrp(t)];
    if (item && (cc.sales || cc.top || cc.units && /sold|sell/.test(t) || cc.order && !cc.open && !cc.po)) return ['sales', () => salesAnswer(t, cc)];
    if (item && (cc.po) && !cc.stock) return ['po', () => poStatus(t, cc)];
    if (item && (cc.stock || cc.low || cc.location || loc || t.split(' ').length <= 4 || /\bhow many\b|\bhow much\b|\bwhere\b/.test(t))) return ['stock', () => stock(item, loc)];
    // ---- purchasing ----
    if (cc.payable && !cc.sales) return ['payables', () => payables(t)];
    if (cc.po && (cc.late || cc.open || /\bstatus\b|\bopen\b|\bincoming\b|\bpending\b|\barriv/.test(t)) && !cc.mrp && !/what to buy|need to buy|should we buy/.test(t)) return ['po', () => poStatus(t, cc)];
    if (cc.late && /\b(supplier|vendor|delivery|deliveries|shipment|inbound)/.test(t)) return ['po', () => poStatus(t, cc)];
    // ---- sales orders: open / late / backordered ----
    if (cc.order && (cc.open || cc.late) && !cc.po) return ['open-orders', () => openOrders(t, cc)];
    if (/\bbackorder/.test(t)) return ['open-orders', () => openOrders(t, cc)];
    // ---- top / worst ----
    if (cc.worst && (cc.sales || cc.product || /seller|flavor|item|product|mover/.test(t))) return ['top-sellers', () => topSellers(t, true)];
    if (cc.top && !cc.customer && !/customer|client|account|retailer/.test(t) && !cc.supplier) return ['top-sellers', () => topSellers(t, false)];
    // ---- money ----
    if (cc.pnl && !(cc.sales && !/profit|margin|p&l|pnl|cogs|cost|expense|loss/.test(t))) return ['pnl', () => pnl(t)];
    // ---- sales / orders / revenue (incl. by customer / location / product) ----
    if (cc.sales || (cc.order && !cc.po && !cc.production) || (cc.units && /sold|sell|move|ship/.test(t)) || (cc.customer && cc.top) || /\bhow many (orders|sales|transactions)\b/.test(t)) return ['sales', () => salesAnswer(t, cc)];
    // ---- inventory & planning ----
    if (/\bstockouts?\b|\bout of stock\b/.test(t)) return ['stockouts', () => stockouts(t)];
    if (cc.low) return ['low-stock', () => lowStock(t)];
    if (cc.plan) return ['planning', () => planningOverview(t)];
    if (cc.mrp || /what (should|do) we (need to )?buy|what to buy|need to buy/.test(t)) return ['mrp', () => mrp(t)];
    if (cc.turnover) return ['turnover', () => turnover(t)];
    // ---- suppliers ----
    if (cc.supplier || findSupplier(t)) return ['suppliers', () => suppliers(t)];
    if (cc.po) return ['po', () => poStatus(t, cc)];
    // ---- production, returns, forecast ----
    if (cc.production && !/\b(can|cans)\b/.test(t) || /\b(yield|scrap|work orders?|production)\b/.test(t)) return ['production', () => production(t)];
    if (cc.returns) return ['returns', () => returnsAnswer(t)];
    if (cc.forecast) return ['forecast', () => forecast(t)];
    // ---- master data ----
    if (findCustomer(t) || cc.customer) return ['customers', () => customers(t)];
    if (cc.product) return ['product', () => productInfo(t, null)];
    if (cc.users) return ['users', () => users()];
    if (cc.settings) return ['settings', () => settingsAnswer(t)];
    if (cc.location && !cc.stock) return ['locations', () => locations(t)];
    if (cc.stock || loc) return ['inventory', () => stockOverview(t)];
    if (cc.dash) return ['dashboard', () => dashboard()];
    if (cc.about) return ['about', () => ABOUT];
    if (cc.company) return ['company', () => COMPANY];
    // ---- last chances: how-to (looser), glossary, bare item ----
    const h = howTo(t, cc.labels || cc.pos ? 1 : 2); if (h) return ['howto', () => h];
    const g = glossary(t); if (g) return ['glossary', () => g];
    if (item) return ['stock', () => stock(item, loc)];
    if (cc.production) return ['production', () => production(t)];
    return ['fallback', () => fallback(t, cc)];
  }
  async function ensureCatalog() { // customers can't read the items table: build a product list from the public catalog
    if (A.profile.role !== 'customer' || (A.refs.items || []).length) return;
    const rows = await A.rpc('portal_catalog', {}, { quiet: true }); const seen = {};
    rows.forEach((r) => { if (!seen[r.item_id]) seen[r.item_id] = { id: r.item_id, name: r.name, barcode: r.barcode, item_type: r.item_type, price: r.price, description: r.description, uom: r.item_type === 'kit' ? 'pack' : 'can', is_secret: false }; });
    A.refs.items = Object.values(seen); A.refs.byBarcode = Object.fromEntries(A.refs.items.map((i) => [String(i.barcode), i]));
  }
  async function answer(raw) {
    await ensureCatalog();
    const [, fn] = route(raw);
    return await fn();
  }

  // =====================================================================================
  // 8. SUGGESTIONS, FALLBACK, INTRO
  // =====================================================================================
  const SUGGEST = {
    staff: ['How many orders did we have last month?', 'What is below reorder point?', 'Sales today', 'Top flavors in Chicago', 'Which POs are late?', 'What does MRP say to buy?', 'Which supplier should we replace?', 'How many Açaí in Chicago?', 'How do I process a return?', 'What is EOQ?', 'EOQ for caffeine', 'Profit this month'],
    customer: ['Is Pineapple available in Chicago?', 'What is in stock in Austin?', 'What flavors do you have?', 'How do I place a pickup order?']
  };
  const HINTS = { // concept → example chips for "did you mean"
    order: ['How many orders did we have last month?', 'Open sales orders'], sales: ['Sales last month', 'Sales by location this month'], units: ['Units sold this week'],
    stock: ['Inventory at Chicago DC', 'How many Açaí in Chicago?'], low: ['What is below reorder point?', 'Any stockouts?'], plan: ['EOQ for caffeine', 'Safety stock for Açaí'],
    supplier: ['Which supplier should we replace?', 'Summit Caffeine scorecard'], po: ['Which POs are late?', 'Open purchase orders'], payable: ['How much do we owe suppliers?'],
    production: ['Production last 30 days', 'Yield and scrap this month'], mrp: ['What does MRP say to buy?'], top: ['Top flavors last month'], worst: ['Slowest sellers this quarter'],
    pnl: ['Profit this month', 'COGS last month'], turnover: ['Inventory turnover'], returns: ['Returns last month'], forecast: ['Forecast for Pineapple'],
    customer: ['Sales by customer last month', 'List our customers'], product: ['What flavors do we sell?', 'What\'s in Pineapple?'], location: ['What locations do we have?'],
    users: ['Who can log in?'], settings: ['What is the tax rate?'], dash: ['How are we doing today?'], labels: ['How do I print labels?'], pos: ['How do I ring up a sale?']
  };
  function fallback(t, cc) {
    let picks = [];
    Object.entries(cc).sort((a, b) => b[1] - a[1]).forEach(([k]) => (HINTS[k] || []).forEach((h) => picks.push(h)));
    if (picks.length < 3) { // look for near-miss words
      const words = t.split(' ').filter((w) => w.length > 3);
      for (const [k, c] of Object.entries(C)) if (HINTS[k] && c.w.some((cw) => words.some((w) => lev(w, cw) <= 2 || cw.startsWith(w.slice(0, 4))))) HINTS[k].forEach((h) => picks.push(h));
    }
    picks = [...new Set(picks)].slice(0, 4);
    const broad = picks.length < 2;
    if (broad) picks = ['Sales last month', 'What is below reorder point?', 'Which POs are late?', 'How do I process a return?'];
    return `<div class="kai-fallback"><b>🤔 I couldn't match that to a report or how-to.</b><br>${broad ? 'I can answer questions about sales, orders, inventory, purchasing, production, MRP, finances, products and customers.' : 'Did you mean one of these?'}</div>${chips(picks)}<div class="small muted" style="margin-top:6px">Tip: name a product, location, customer or period, e.g. "Pineapple sales in Miami last week".</div>`;
  }
  const intro = () => `Aloha${A.profile.full_name ? ', ' + E(A.profile.full_name.split(' ')[0]) : ''}! I'm <b>Mr. Right</b>, your ERP assistant. I always have the right answer. ` +
    (A.profile.role === 'customer'
      ? `Ask me what's in stock where, about our flavors and prices, or how to place a pickup order.${chips(SUGGEST.customer)}`
      : `I answer from live data. Ask me about:<ul style="margin:6px 0;padding-left:18px"><li><b>Sales & orders</b>: counts, revenue, average order, by day, location, customer or product</li><li><b>Inventory</b>: stock by item and location, low stock, reorder points, EOQ, safety stock</li><li><b>Purchasing</b>: open and late POs, suppliers, payables, MRP</li><li><b>Production, returns, forecast, P&L, turnover</b></li><li><b>Products, customers, users</b>, how-to steps and ERP terms</li></ul>Pick a period like "last month" or "in November".${chips(SUGGEST.staff)}`);

  // =====================================================================================
  // 9. UI
  // =====================================================================================
  function init() {
    A = window.App; F = A.fmt; E = A.esc;
    if (!A.refs.byId && A.refs.items) A.refs.byId = A.refs.item || Object.fromEntries(A.refs.items.map((i) => [i.id, i]));
    if (!VOCAB) {
      VOCAB = new Set(Object.keys(TYPOS).map((k) => TYPOS[k]));
      Object.values(C).forEach((c) => c.w.forEach((w) => w.split(' ').forEach((x) => VOCAB.add(x))));
      ['how', 'many', 'much', 'what', 'which', 'where', 'when', 'week', 'month', 'quarter', 'year', 'today', 'yesterday', 'last', 'this', 'chicago', 'austin', 'miami', 'seattle', 'phoenix', 'pineapple', 'banana', 'coconut', 'ocean', 'water', 'variety', 'wright', 'acai', 'flavoring', 'caffeine', 'citric', 'sugar', 'label', 'sleeve', 'carton', 'purified', 'premix', 'reorder', 'safety', 'point', 'order', 'orders', 'process', 'receive', 'transfer', 'adjust', 'print', 'labels', 'scanner', 'quarantine', 'fulfill', 'average', 'value', 'customer', 'customers', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].concat(MONTHS).forEach((w) => VOCAB.add(w));
      (A.refs.customers || []).forEach((c) => norm(c.name).split(' ').forEach((w) => VOCAB.add(w)));
      (A.refs.suppliers || []).forEach((c) => norm(c.name).split(' ').forEach((w) => VOCAB.add(w)));
      Object.keys(window.GLOSSARY || {}).forEach((k) => k.split(' ').forEach((w) => VOCAB.add(w)));
    }
  }
  function mount() {
    if (document.getElementById('kai')) return;
    init();
    const css = document.createElement('style');
    css.textContent = `
      #kai-btn{position:fixed;right:20px;bottom:20px;z-index:950;border:0;border-radius:999px;background:linear-gradient(135deg,#f26b55,#e2553f);color:#fff;font:600 14px var(--font);padding:12px 18px 12px 14px;box-shadow:0 8px 24px rgba(226,85,63,.35);cursor:pointer;display:flex;gap:8px;align-items:center}
      #kai-btn:hover{transform:translateY(-1px)} .face{width:30px;height:30px;border-radius:50%;object-fit:cover;object-position:top;border:2px solid #fff;flex:none;background:#fff} #kai-btn .dot{width:26px;height:26px;border-radius:50%;background:#fff;color:#e2553f;display:grid;place-items:center;font-weight:800}
      #kai{position:fixed;right:20px;bottom:84px;z-index:960;width:min(420px,calc(100vw - 24px));height:min(600px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;border:1px solid var(--line)}
      #kai.open{display:flex} #kai .kh{background:linear-gradient(120deg,var(--teal-900),var(--teal-600));color:#fff;padding:12px 16px;display:flex;align-items:center;gap:10px}
      #kai .kh b{font-size:15px} #kai .kh span{font-size:11.5px;opacity:.8;display:block} #kai .kh button{margin-left:auto;background:none;border:0;color:#fff;font-size:22px;cursor:pointer}
      #kai .km{flex:1;overflow-y:auto;padding:14px;background:var(--sand-50)} #kai .msg{max-width:92%;margin-bottom:10px;padding:9px 12px;border-radius:12px;font-size:13px;line-height:1.5}
      #kai .bot{position:relative;margin-left:30px;background:#fff;border:1px solid var(--line);border-top-left-radius:4px} #kai .bot::before{content:"";position:absolute;left:-30px;top:0;width:24px;height:24px;border-radius:50%;background:url(img/dr-wright.png) center top/cover;border:1.5px solid var(--line)} #kai .me{background:var(--teal-600);color:#fff;margin-left:auto;border-top-right-radius:4px}
      #kai .msg table.t td,#kai .msg table.t th{padding:4px 6px;font-size:12px} #kai .msg .formula{font-size:11.5px;padding:8px}
      #kai .kai-range{display:inline-block;background:var(--teal-50);color:var(--teal-700);border:1px solid var(--teal-100);border-radius:999px;padding:1px 9px;font-size:11.5px;font-weight:600;margin-bottom:4px}
      #kai .kai-fallback{background:#fff7e6;border:1px dashed #e0a43a;border-radius:10px;padding:8px 10px;color:#6b4a00}
      #kai form{display:flex;gap:6px;padding:10px;border-top:1px solid var(--line)} #kai form input{flex:1}
      .kai-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px} .kai-chip{border:1px solid var(--teal-100);background:var(--teal-50);color:var(--teal-700);border-radius:999px;padding:4px 10px;font:500 12px var(--font);cursor:pointer}
      .toasts{bottom:84px!important} @media print{#kai,#kai-btn{display:none!important}}`;
    document.head.appendChild(css);
    const btn = document.createElement('button'); btn.id = 'kai-btn'; btn.className = 'no-print'; btn.innerHTML = '<img class="face" src="img/dr-wright.png" alt="">Ask Mr. Right';
    const box = document.createElement('div'); box.id = 'kai'; box.className = 'no-print';
    box.innerHTML = `<div class="kh"><img class="face" src="img/dr-wright.png" alt="Mr. Right" style="width:38px;height:38px"><div><b>Mr. Right · ERP assistant</b><span>Answers from live Kauai Energy data</span></div><button aria-label="Close">×</button></div>
      <div class="km"></div><form><input placeholder="Ask about sales, stock, POs, MRP, how-tos…" autocomplete="off"><button class="btn primary">Send</button></form>`;
    document.body.append(btn, box);
    const msgs = box.querySelector('.km'), input = box.querySelector('input');
    const add = (html, who) => { const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; };
    const ask = async (q) => {
      if (!q.trim()) return; add(E(q), 'me'); input.value = '';
      const wait = add('<span class="muted">Mr. Right is checking…</span>', 'bot');
      try { wait.innerHTML = await answer(q); } catch (e) { console.error(e); wait.innerHTML = 'Sorry, I couldn\'t get that data (' + E(e.message || e) + '). Try rephrasing, or open the page from the sidebar.'; }
      msgs.scrollTop = msgs.scrollHeight;
    };
    btn.onclick = () => { box.classList.toggle('open'); if (box.classList.contains('open')) { if (!msgs.children.length) add(intro(), 'bot'); input.focus(); } };
    box.querySelector('.kh button').onclick = () => box.classList.remove('open');
    box.querySelector('form').onsubmit = (e) => { e.preventDefault(); ask(input.value); };
    msgs.addEventListener('click', (e) => { const c = e.target.closest('.kai-chip'); if (c) ask(c.textContent); });
  }
  window.Assistant = { mount, answer, route: async (q) => { init(); await ensureCatalog(); return route(q)[0]; }, period: (q) => { init(); return period(norm(q)); }, _prep: (q) => { init(); return prep(q).t; } };
})();
