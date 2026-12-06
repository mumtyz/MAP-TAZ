"""Stand-in for Supabase GoTrue (auth only) + a pass-through to a REAL PostgREST for /rest/v1."""
import json, time, base64, hmac, hashlib, threading, http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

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
        self.send_header("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, prefer, accept, accept-profile, content-profile, range, x-supabase-api-version")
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
    def _route(self, method):
        u = urlparse(self.path)
        if u.path.startswith("/rest/v1/"): return self._proxy(method)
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
