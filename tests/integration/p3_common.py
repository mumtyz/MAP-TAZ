import os, re, sys, json, time, signal, socket, struct, zlib, threading, subprocess, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, "/tmp/e2e")
os.environ["PLAYWRIGHT_BROWSERS_PATH"] = "/opt/pw-browsers"
import mock_stack as m

BASE, MOCK, TILES = "http://localhost:3100", "http://127.0.0.1:54399", "http://127.0.0.1:54500"
BASEMAPS = json.dumps([{"id": "tiles-test", "label": "Test tiles", "category": "streets", "kind": "raster",
                        "url": TILES + "/{z}/{x}/{y}.png", "attribution": "© Test tiles"}])
ENV = {**os.environ, "NEXT_PUBLIC_SUPABASE_URL": MOCK, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": "test-publishable-key",
       "NEXT_PUBLIC_SITE_URL": BASE, "NEXT_PUBLIC_BASEMAPS": BASEMAPS}
GL_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

def launch_opts(args=()):
    """Playwright launch options. With CHROMIUM_PATH set, use that Chromium binary (e.g. one extracted from @sparticuz/chromium)."""
    o = dict(args=list(args))
    if os.environ.get("CHROMIUM_PATH"):
        o["executable_path"] = os.environ["CHROMIUM_PATH"]; o["args"] += ["--no-sandbox", "--use-gl=angle", "--disable-dev-shm-usage"]
    return o
results, tile_hits = [], []

def check(name, cond, detail="", page=None):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""), flush=True)
    if not cond and page is not None:
        try: print("   url:", page.url, "| text:", " ".join(page.inner_text("body").split())[:380], flush=True)
        except Exception as e: print("   (could not dump page)", e)
def sql(q):
    r = subprocess.run(["su", "postgres", "-c", "psql -qAt -v ON_ERROR_STOP=1 qtag_test"], input=q, text=True, capture_output=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()
def seen(loc, timeout=8000):
    try: loc.first.wait_for(state="visible", timeout=timeout); return True
    except Exception: return False
def api(who, path, method="GET", body=None):
    h = {"apikey": "x", "Content-Type": "application/json", "Prefer": "return=representation"}
    if who: h["Authorization"] = "Bearer " + m.token_for(m.USERS[who])
    req = urllib.request.Request(MOCK + "/rest/v1/" + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)
    try: r = urllib.request.urlopen(req); t = r.read(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read(); return e.code, (json.loads(t) if t else None)

def _png(w=256, h=256, rgb=(214, 226, 222)):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    def chunk(t, d): c = struct.pack(">I", len(d)) + t + d; return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
PNG = _png()
class TileHandler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        tile_hits.append(self.path); self.send_response(200); self.send_header("Content-Type", "image/png")
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Content-Length", str(len(PNG))); self.end_headers(); self.wfile.write(PNG)

def port_busy(port):
    with socket.socket() as sk:
        sk.settimeout(0.5); return sk.connect_ex(("127.0.0.1", port)) == 0

class Stack:
    def start(self):
        for port in (3100, 3001, 54399, 54500):
            if port_busy(port): sys.exit(f"port {port} already in use: refusing to run against a stale server")
        subprocess.run(["/tmp/resetdb.sh"], capture_output=True)
        vals = ",".join(f"('{u['id']}','{u['email']}',now(),'{json.dumps({'full_name': u['name']})}')" for u in m.USERS.values())
        sql(f"insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values {vals};")
        self.pg = subprocess.Popen(["/opt/postgrest/postgrest", "/tmp/e2e/pgrst.conf"], stdout=open("/tmp/e2e/pgrst.log", "w"), stderr=subprocess.STDOUT)
        m.start(54399)
        ts = ThreadingHTTPServer(("127.0.0.1", 54500), TileHandler); ts.daemon_threads = True
        threading.Thread(target=ts.serve_forever, daemon=True).start()
        self.nx = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-p", "3100"], cwd="/home/claude/qtag", env=ENV,
                                   stdout=open("/tmp/e2e/next3.log", "w"), stderr=subprocess.STDOUT, start_new_session=True)
        for url in ("http://127.0.0.1:3001/", BASE + "/"):
            for _ in range(80):
                try: urllib.request.urlopen(url, timeout=1); break
                except urllib.error.HTTPError: break
                except Exception: time.sleep(0.5)
    def stop(self):
        try: os.killpg(self.nx.pid, signal.SIGTERM)
        except ProcessLookupError: pass
        self.pg.terminate()

def make_project(owner="siti", members=None, name="Map Test"):
    """Project owned by `owner`, plus {user: role}. One statement, so the deferred owner invariant holds at commit."""
    o = m.USERS[owner]["id"]
    rows = [f"select id, '{o}'::uuid, 'owner'::project_role from p"] + [
        f"select id, '{m.USERS[w]['id']}'::uuid, '{r}'::project_role from p" for w, r in (members or {}).items()]
    return sql(f"with p as (insert into projects (name, owner_id) values ('{name}', '{o}') returning id), "
               f"mem as (insert into project_members (project_id, user_id, role) {' union all '.join(rows)} returning 1) "
               f"select id from p;").split()[0]

def login(page, who):
    page.goto(BASE + "/login"); page.wait_for_load_state("networkidle")
    u = m.USERS[who]; page.fill("#email", u["email"]); page.fill("#password", u["password"])
    page.get_by_role("button", name="Sign in", exact=True).click(); page.wait_for_url("**/dashboard")

def open_map(page, pid):
    page.goto(f"{BASE}/projects/{pid}/map"); page.wait_for_selector("canvas.maplibregl-canvas", timeout=20000)
    page.wait_for_selector("[data-testid=coords]", timeout=20000)

def readout(page):
    t = page.locator("[data-testid=coords]").inner_text()
    mm = re.match(r"(-?\d+\.\d+), (-?\d+\.\d+)(?: · z([\d.]+))?", t)
    return float(mm.group(1)), float(mm.group(2)), float(mm.group(3) or 0)   # lat, lng, zoom
def at(page, x, y):
    page.mouse.move(x, y); page.wait_for_timeout(150); lat, lng, _ = readout(page); return lat, lng
