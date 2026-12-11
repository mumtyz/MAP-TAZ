#!/usr/bin/env python3
"""The Storage stand-in in mock_stack.py, exercised directly (no browser): RLS from the real storage.objects policies,
bucket limits, signed links, removal. Run after setup_sandbox.sh; needs PostgREST running (the browser suites start it)."""
import sys, json, time, subprocess, urllib.request, urllib.error, uuid
sys.path.insert(0, "/tmp/e2e")
import mock_stack as m

PORT = 54399; MOCK = f"http://127.0.0.1:{PORT}"
def sql(q):
    r = subprocess.run(["su", "postgres", "-c", "psql -qAt -v ON_ERROR_STOP=1 qtag_test"], input=q, text=True, capture_output=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()
results = []
def check(name, cond, detail=""):
    results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""), flush=True)

def req(method, path, token=None, body=None, headers=None, raw=None):
    h = dict(headers or {})
    if token: h["Authorization"] = "Bearer " + token
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    if body is not None: h["Content-Type"] = "application/json"
    r = urllib.request.Request(MOCK + path, data=data, headers=h, method=method)
    try:
        resp = urllib.request.urlopen(r); t = resp.read(); return resp.status, t, resp.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers

def multipart(data, ctype):
    b = "----t" + uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"cacheControl\"\r\n\r\n3600\r\n--{b}\r\nContent-Disposition: form-data; name=\"\"; filename=\"blob\"\r\nContent-Type: {ctype}\r\n\r\n").encode() + data + f"\r\n--{b}--\r\n".encode()
    return body, {"Content-Type": f"multipart/form-data; boundary={b}"}

m.start(PORT)
tok = lambda who: m.token_for(m.USERS[who])
sql("delete from storage.objects;")
vals = ",".join(f"('{u['id']}','{u['email']}',now())" for u in m.USERS.values())
sql(f"insert into auth.users (id,email,email_confirmed_at) values {vals} on conflict do nothing;")
o = m.USERS["siti"]["id"]
pid = sql(f"with p as (insert into projects (name, owner_id) values ('Storage mock', '{o}') returning id), "
          f"mem as (insert into project_members (project_id, user_id, role) "
          f"select id, '{o}'::uuid, 'owner'::project_role from p union all "
          f"select id, '{m.USERS['budi']['id']}'::uuid, 'contributor'::project_role from p union all "
          f"select id, '{m.USERS['cici']['id']}'::uuid, 'viewer'::project_role from p returning 1) select id from p;").split()[0]
lid = sql(f"insert into layers (project_id, name, geometry_type, created_by) values ('{pid}', 'L', 'Point', '{o}') returning id;").split()[0]
fid_b = sql(f"insert into features (layer_id, geometry, created_by) values ('{lid}', extensions.st_geomfromtext('POINT(110 -7)', 4326), '{m.USERS['budi']['id']}') returning id;").split()[0]
fid_s = sql(f"insert into features (layer_id, geometry, created_by) values ('{lid}', extensions.st_geomfromtext('POINT(110.1 -7)', 4326), '{o}') returning id;").split()[0]

img = b"RIFF....WEBPfake-bytes" * 10
name_b = f"{pid}/{fid_b}/{uuid.uuid4()}.webp"; name_s = f"{pid}/{fid_s}/{uuid.uuid4()}.webp"
def upload(who, name, data=img, ctype="image/webp"):
    body, h = multipart(data, ctype); return req("POST", f"/storage/v1/object/photos/{name}", tok(who), raw=body, headers=h)

st, t, _ = upload("budi", name_b); check("contributor uploads into their own feature's folder", st == 200 and json.loads(t)["Key"] == "photos/" + name_b, f"{st} {t[:100]}")
st, t, _ = upload("budi", name_s); check("contributor cannot upload into someone else's feature (storage RLS)", st == 403, f"{st} {t[:100]}")
st, t, _ = upload("cici", name_s); check("viewer cannot upload", st == 403)
st, t, _ = upload("siti", name_s); check("owner uploads anywhere in the project", st == 200)
st, t, _ = upload("siti", f"{pid}/{fid_s}/{uuid.uuid4()}.webp", b"x" * 2_100_000); check("object over the bucket's 2 MB limit is refused (413)", st == 413, str(st))
st, t, _ = upload("siti", f"{pid}/{fid_s}/{uuid.uuid4()}.png", img, "image/png"); check("type outside the bucket's allow-list is refused (415)", st == 415, str(st))
st, t, _ = upload("siti", name_s); check("same name twice is a conflict", st == 409, str(st))
st, t, _ = req("POST", f"/storage/v1/object/photos/{name_b}", None, raw=b"x"); check("no token: refused", st == 401)

def sign(who, names):
    st, t, _ = req("POST", "/storage/v1/object/sign/photos", tok(who), body={"expiresIn": 3600, "paths": names}); return st, json.loads(t)
st, out = sign("cici", [name_b, name_s]); check("viewer gets signed links for project objects", st == 200 and all(o["signedURL"] for o in out), str(out)[:200])
st, out_d = sign("dewi", [name_b]); check("an outsider gets no link (object is invisible under RLS)", out_d[0]["signedURL"] is None and out_d[0]["error"], str(out_d))
url = out[0]["signedURL"]
st, t, h = req("GET", "/storage/v1" + url); check("signed link serves the bytes with their content type", st == 200 and t == img and h["Content-Type"] == "image/webp" and h["Access-Control-Allow-Origin"] == "*", f"{st} {h.get('Content-Type')}")
st, t, _ = req("GET", "/storage/v1" + url.split("token=")[0] + "token=1.bad"); check("a forged or expired token is refused", st == 400)
old = int(time.time()) - 10; st, t, _ = req("GET", "/storage/v1" + url.split("token=")[0] + f"token={old}.{m.b64(b'x')}"); check("an expired token is refused", st == 400)

def remove(who, names):
    st, t, _ = req("DELETE", "/storage/v1/object/photos", tok(who), body={"prefixes": names}); return st, json.loads(t)
st, out = remove("cici", [name_b]); check("viewer's remove deletes nothing (RLS)", st == 200 and out == [] and ("photos", name_b) in m.OBJECTS)
st, out = remove("budi", [name_s]); check("contributor cannot remove another user's object", out == [] and ("photos", name_s) in m.OBJECTS)
st, out = remove("budi", [name_b]); check("contributor removes their own object", [o["name"] for o in out] == [name_b] and ("photos", name_b) not in m.OBJECTS)
st, out = remove("siti", [name_s, "no/such/object.webp"]); check("owner removes any object; unknown names are skipped", [o["name"] for o in out] == [name_s])
check("nothing is left behind", not m.OBJECTS and sql("select count(*) from storage.objects") == "0")
sys.exit(0 if all(results) else 1)
