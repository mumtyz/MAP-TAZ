"""Stand-in for Supabase GoTrue (auth only) + a pass-through to a REAL PostgREST for /rest/v1."""
import json, time, base64, hmac, hashlib, threading, http.client, email, email.policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, quote, unquote

SECRET = b"super-secret-jwt-token-with-at-least-32-characters-long"
PGRST = ("127.0.0.1", 3001)
USERS = {
    "siti": dict(id="00000000-0000-0000-0000-0000000000a1", email="siti@example.com", password="correct-horse-1", name="Siti Owner"),
    "budi": dict(id="00000000-0000-0000-0000-0000000000a2", email="budi@example.com", password="correct-horse-2", name="Budi Santoso"),
    "cici": dict(id="00000000-0000-0000-0000-0000000000a3", email="cici@example.com", password="correct-horse-3", name="Cici Stranger"),
    "dewi": dict(id="00000000-0000-0000-0000-0000000000a4", email="dewi@example.com", password="correct-horse-4", name="Dewi Outsider"),
}
BY_EMAIL = {u["email"]: u for u in USERS.values()}
BY_ID = {u["id"]: u for u in USERS.values()}
revoked = set()
# --- Storage stand-in (Phase 4). Files are kept in memory; ACCESS is decided by the real storage.objects RLS policies,
# because every operation is forwarded to PostgREST (schema "storage") with the caller's own JWT, as the real Storage API does.
OBJECTS = {}        # (bucket, name) -> (bytes, content_type)
storage_log = []    # (action, bucket, name, status)
BUCKET_RULES = {"photos": dict(max_bytes=2097152, mime={"image/webp", "image/jpeg"})}   # mirrors the migration's bucket row
log = []
signups = []
recovers = []

def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
def unb64(s): return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
def sign(claims):
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); p = b64(json.dumps(claims).encode())
    return f"{h}.{p}." + b64(hmac.new(SECRET, f"{h}.{p}".encode(), hashlib.sha256).digest())
def verify(token):
    try:
        h, p, s = token.split(".")
        if not hmac.compare_digest(s, b64(hmac.new(SECRET, f"{h}.{p}".encode(), hashlib.sha256).digest())): return None
        c = json.loads(unb64(p))
        return c if c.get("exp", 0) > time.time() else None
    except Exception: return None
def token_for(u):
    return sign({"sub": u["id"], "role": "authenticated", "aud": "authenticated", "email": u["email"], "exp": int(time.time()) + 3600})
def user_json(u):
    return {"id": u["id"], "aud": "authenticated", "role": "authenticated", "email": u["email"], "email_confirmed_at": "2026-01-01T00:00:00Z",
            "phone": "", "app_metadata": {"provider": "email", "providers": ["email"]}, "user_metadata": {"full_name": u["name"]},
            "identities": [], "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"}

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, prefer, accept, accept-profile, content-profile, range, x-supabase-api-version, x-upsert, cache-control, x-metadata")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, HEAD, OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "content-range, content-profile")
    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.send_header("Content-Length", "0"); self.end_headers()
    def _send(self, code, obj=None):
        body = json.dumps(obj).encode() if obj is not None else b""
        self.send_response(code); self._cors(); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""
    def _bearer(self): return (self.headers.get("Authorization") or "").replace("Bearer ", "")
    def _proxy(self, method):
        u = urlparse(self.path); body = self._body()
        path = u.path[len("/rest/v1"):] + ("?" + u.query if u.query else "")
        headers = {k: v for k, v in self.headers.items() if k.lower() in ("content-type", "accept", "prefer", "range", "accept-profile", "content-profile", "authorization")}
        if not verify(self._bearer()): headers.pop("Authorization", None)   # publishable key etc. => anonymous
        log.append((method, u.path))
        conn = http.client.HTTPConnection(*PGRST, timeout=30)
        conn.request(method, path, body=body or None, headers=headers); r = conn.getresponse(); data = r.read()
        self.send_response(r.status); self._cors()
        for k in ("Content-Type", "Content-Range", "Content-Profile"):
            if r.getheader(k): self.send_header(k, r.getheader(k))
        self.send_header("Content-Length", str(len(data) if method != "HEAD" else 0)); self.end_headers()
        if method != "HEAD": self.wfile.write(data)

    # ----------------------------------------------------------------------------------------- Storage stand-in
    def _rest(self, method, path, token, body=None, prefer=None):
        h = {"Authorization": "Bearer " + token, "Accept-Profile": "storage", "Content-Profile": "storage", "Content-Type": "application/json"}
        if prefer: h["Prefer"] = prefer
        conn = http.client.HTTPConnection(*PGRST, timeout=30)
        conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        r = conn.getresponse(); t = r.read()
        try: return r.status, (json.loads(t) if t else None)
        except ValueError: return r.status, None
    def _storage_error(self, code, message):
        self._send(code, {"statusCode": str(code), "error": "error", "message": message})
    def _signature(self, bucket, name, exp):
        return b64(hmac.new(SECRET, f"{bucket}/{name}/{exp}".encode(), hashlib.sha256).digest())
    def _storage(self, method, u):
        rest = u.path[len("/storage/v1"):]
        parts = [unquote(x) for x in rest.split("/")]            # ["", "object", ...]
        # signed download: no Authorization header (it is an <img src>), the token is the credential
        if method == "GET" and rest.startswith("/object/sign/") and len(parts) >= 5:
            bucket, name = parts[3], "/".join(parts[4:])
            tok = (parse_qs(u.query).get("token") or [""])[0]
            exp, _, sig = tok.partition(".")
            ok = exp.isdigit() and int(exp) > time.time() and hmac.compare_digest(sig, self._signature(bucket, name, exp))
            obj = OBJECTS.get((bucket, name))
            storage_log.append(("download", bucket, name, 200 if ok and obj else 400))
            if not (ok and obj): return self._storage_error(400, "Invalid or expired token, or no such object")
            data, ctype = obj
            self.send_response(200); self._cors(); self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data); return
        token = self._bearer(); claims = verify(token)
        if not claims: self._body(); return self._storage_error(401, "Invalid JWT")
        if method == "POST" and rest.startswith("/object/sign/") and len(parts) == 4:
            bucket = parts[3]; req = json.loads(self._body() or b"{}"); exp = int(time.time()) + int(req.get("expiresIn") or 3600); out = []
            for name in req.get("paths", []):
                status, rows = self._rest("GET", f"/objects?select=name&bucket_id=eq.{quote(bucket)}&name=eq.{quote(name, safe='')}", token)
                found = status == 200 and bool(rows)                    # RLS decides: no row visible => "not found", like the real API
                storage_log.append(("sign", bucket, name, 200 if found else 404))
                out.append({"path": name, "error": None, "signedURL": f"/object/sign/{quote(bucket)}/{quote(name)}?token={exp}.{self._signature(bucket, name, exp)}"} if found
                           else {"path": name, "error": "Object not found", "signedURL": None})
            return self._send(200, out)
        if method == "POST" and rest.startswith("/object/") and len(parts) >= 4:
            bucket, name = parts[2], "/".join(parts[3:])
            raw = self._body(); msg = email.message_from_bytes(b"Content-Type: " + (self.headers.get("Content-Type") or "").encode() + b"\r\n\r\n" + raw, policy=email.policy.HTTP)
            blob = next((p for p in msg.iter_parts() if p.get_param("name", header="content-disposition") == "" ), None) if msg.is_multipart() else None
            if blob is None: return self._storage_error(400, "no file part")
            data = blob.get_payload(decode=True) or b""; ctype = blob.get_content_type()
            rules = BUCKET_RULES.get(bucket)
            if rules and len(data) > rules["max_bytes"]: storage_log.append(("upload", bucket, name, 413)); return self._storage_error(413, "The object exceeded the maximum allowed size")
            if rules and ctype not in rules["mime"]: storage_log.append(("upload", bucket, name, 415)); return self._storage_error(415, "mime type " + ctype + " is not supported")
            status, res = self._rest("POST", "/objects", token, {"bucket_id": bucket, "name": name, "owner_id": claims["sub"]}, "return=representation")
            storage_log.append(("upload", bucket, name, status))
            if status == 409: return self._storage_error(409, "The resource already exists")
            if status >= 300: return self._storage_error(403, "new row violates row-level security policy")
            OBJECTS[(bucket, name)] = (data, ctype)
            return self._send(200, {"Id": res[0]["id"] if res else "", "Key": f"{bucket}/{name}"})
        if method == "DELETE" and rest.startswith("/object/") and len(parts) == 3:
            bucket = parts[2]; req = json.loads(self._body() or b"{}"); removed = []
            for name in req.get("prefixes", []):
                status, rows = self._rest("DELETE", f"/objects?bucket_id=eq.{quote(bucket)}&name=eq.{quote(name, safe='')}", token, prefer="return=representation")
                storage_log.append(("remove", bucket, name, status if not rows else 200))
                if status < 300 and rows:                               # a row was deleted => RLS allowed it
                    OBJECTS.pop((bucket, name), None); removed.append({"name": name, "bucket_id": bucket})
            return self._send(200, removed)
        self._body(); self._storage_error(404, "not mocked: " + u.path)
    def _route(self, method):
        u = urlparse(self.path)
        if u.path.startswith("/rest/v1/"): return self._proxy(method)
        if u.path.startswith("/storage/v1/"): return self._storage(method, u)
        q = parse_qs(u.query)
        if method == "POST" and u.path == "/auth/v1/token":
            b = json.loads(self._body() or b"{}"); user = BY_EMAIL.get(b.get("email"))
            if q.get("grant_type") == ["password"] and user and user["password"] == b.get("password"):
                t = token_for(user)
                return self._send(200, {"access_token": t, "token_type": "bearer", "expires_in": 3600, "expires_at": int(time.time()) + 3600,
                                        "refresh_token": "r-" + user["id"][-4:], "user": user_json(user)})
            return self._send(400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"})
        if method == "GET" and u.path == "/auth/v1/user":
            t = self._bearer(); c = verify(t)
            if c and t not in revoked and c["sub"] in BY_ID: return self._send(200, user_json(BY_ID[c["sub"]]))
            return self._send(401, {"code": 401, "error_code": "bad_jwt", "msg": "invalid JWT"})
        if method == "POST" and u.path == "/auth/v1/logout":
            self._body(); revoked.add(self._bearer()); return self._send(204)
        if method == "POST" and u.path == "/auth/v1/signup":
            b = json.loads(self._body() or b"{}"); signups.append((self.path, b))
            return self._send(200, {**user_json(USERS["cici"]), "email": b.get("email"), "user_metadata": b.get("data", {}), "email_confirmed_at": None})
        if method == "POST" and u.path == "/auth/v1/recover":
            recovers.append((self.path, json.loads(self._body() or b"{}"))); return self._send(200, {})
        if method == "GET" and u.path == "/auth/v1/authorize": return self._send(200, {"ok": True})
        self._body(); self._send(404, {"msg": "not mocked: " + u.path})
    def do_GET(self): self._route("GET")
    def do_POST(self): self._route("POST")
    def do_PATCH(self): self._route("PATCH")
    def do_PUT(self): self._route("PUT")
    def do_DELETE(self): self._route("DELETE")
    def do_HEAD(self): self._route("HEAD")

def start(port):
    srv = ThreadingHTTPServer(("127.0.0.1", port), H); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
