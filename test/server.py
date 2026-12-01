"""LOCAL TEST SERVER ONLY. Serves the static site and a tiny PostgREST-like API backed by the local
Postgres test DB, executing every query as the signed-in app user (same RLS + RPC checks as Supabase)."""
import json, os, re, subprocess, sys
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
sys.path.insert(0, os.path.dirname(__file__))
from db import run

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IDENT = re.compile(r'^[a-z_][a-z0-9_]*$')

def lit(v):
    if v is None: return 'null'
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return repr(v)
    if isinstance(v, (list, dict)): return "'" + json.dumps(v).replace("'", "''") + "'::jsonb"
    return "'" + str(v).replace("'", "''") + "'"

def ident(s):
    if not IDENT.match(s): raise ValueError('bad identifier ' + s)
    return s

_ret = {}
def fn_kind(fn):
    if fn not in _ret:
        r = run(f"select proretset, prorettype::regtype::text t from pg_proc where proname = '{ident(fn)}' and pronamespace = 'public'::regnamespace")
        _ret[fn] = r[0] if r else None
    return _ret[fn]

class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
    def _json(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
        user = self.headers.get('X-User') or None
        try:
            if self.path == '/mock/login':
                ok = run(f"select 1 from auth.users where lower(email) = lower({lit(body['email'])})")
                return self._json(200 if ok else 400, {'ok': bool(ok)} if ok else {'message': 'Invalid login credentials'})
            if self.path == '/mock/query':
                cols = body.get('select') or '*'
                if cols != '*': cols = ', '.join(ident(c.strip()) for c in cols.split(','))
                sql = f"select {cols} from {ident(body['table'])}"
                where = []
                for op, col, val in body.get('filters', []):
                    c = ident(col)
                    if op == 'eq': where.append(f"{c} is null" if val is None else f"{c} = {lit(val)}")
                    elif op == 'neq': where.append(f"{c} is distinct from {lit(val)}")
                    elif op == 'in': where.append(f"{c} in ({', '.join(lit(v) for v in val)})" if val else 'false')
                    elif op in ('gt', 'gte', 'lt', 'lte'): where.append(f"{c} {dict(gt='>', gte='>=', lt='<', lte='<=')[op]} {lit(val)}")
                    else: raise ValueError('unsupported filter ' + op)
                if where: sql += ' where ' + ' and '.join(where)
                if body.get('order'): sql += ' order by ' + ', '.join(f"{ident(c)} {'asc' if a else 'desc'}" for c, a in body['order'])
                if body.get('limit'): sql += f" limit {int(body['limit'])}"
                return self._json(200, run(sql, user))
            if self.path == '/mock/rpc':
                fn = ident(body['fn']); k = fn_kind(fn)
                if not k: return self._json(404, {'message': f'function {fn} not found'})
                args = ', '.join(f"{ident(a)} => {lit(v)}" for a, v in (body.get('args') or {}).items())
                if k['proretset']: return self._json(200, run(f"select * from {fn}({args})", user))
                r = run(f"select {fn}({args}) as v", user)
                return self._json(200, None if k['t'] == 'void' else r[0]['v'])
        except RuntimeError as e:
            return self._json(400, {'message': str(e).replace('ERROR:  ', '')})
        except Exception as e:
            return self._json(500, {'message': repr(e)})
        self._json(404, {'message': 'not found'})

if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    print(f'serving {ROOT} on http://127.0.0.1:{port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
