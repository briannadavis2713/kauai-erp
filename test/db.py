"""Tiny helper: run SQL against the local test DB *as a given app user*, the way PostgREST would
(session_user = authenticator, role = authenticated, JWT sub = the user's id)."""
import json, subprocess

def _uid(email):
    out = subprocess.run(["psql", "-d", "erp", "-At", "-c", f"select id from auth.users where email = '{email}'"],
                         capture_output=True, text=True).stdout.strip()
    return out or None

_cache = {}
def run(sql, email=None, as_json=True):
    prefix = ""
    if email:
        uid = _cache.get(email) or _uid(email); _cache[email] = uid
        prefix = ("set session authorization authenticator; set role authenticated; "
                  f"select set_config('request.jwt.claim.sub', '{uid}', false) \\g /dev/null\n")
    body = f"select coalesce(json_agg(_r), '[]') from ({sql}) _r;" if as_json else sql
    p = subprocess.run(["psql", "-d", "erp", "-At", "-v", "ON_ERROR_STOP=1", "-q"], input=prefix + body,
                       capture_output=True, text=True)
    if p.returncode != 0:
        msg = p.stderr.strip().splitlines()
        raise RuntimeError(next((l for l in msg if "ERROR" in l), p.stderr.strip()))
    return json.loads(p.stdout) if as_json and p.stdout.strip() else p.stdout

def one(sql, email=None):
    r = run(sql, email); return r[0] if r else None
