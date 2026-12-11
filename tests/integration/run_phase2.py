import os, re, sys, json, time, signal, socket, subprocess, urllib.request, urllib.error
from urllib.parse import unquote
sys.path.insert(0, "/tmp/e2e")
os.environ["PLAYWRIGHT_BROWSERS_PATH"] = "/opt/pw-browsers"
import mock_stack as m
from playwright.sync_api import sync_playwright

BASE, MOCK = "http://localhost:3100", "http://127.0.0.1:54399"
env = {**os.environ, "NEXT_PUBLIC_SUPABASE_URL": MOCK, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": "test-publishable-key", "NEXT_PUBLIC_SITE_URL": BASE}
results = []
def check(name, cond, detail="", page=None):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""), flush=True)
    if not cond and page is not None:
        try: print("   url:", page.url, "| text:", " ".join(page.inner_text("body").split())[:420], flush=True)
        except Exception as e: print("   (could not dump page)", e)
def seen(loc, timeout=8000):
    try: loc.first.wait_for(state="visible", timeout=timeout); return True
    except Exception: return False
def sql(q):
    r = subprocess.run(["su", "postgres", "-c", "psql -qAt -v ON_ERROR_STOP=1 qtag_test"], input=q, text=True, capture_output=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()
def settle(p): p.wait_for_load_state("networkidle")
def overflow(p): return p.evaluate("document.documentElement.scrollWidth - window.innerWidth")
def login(p, who, nxt=None):
    p.goto(BASE + "/login" + (f"?next={nxt}" if nxt else "")); settle(p)
    u = m.USERS[who]; p.fill("#email", u["email"]); p.fill("#password", u["password"])
    p.get_by_role("button", name="Sign in", exact=True).click()
def logout(p):
    p.get_by_role("button", name="Sign out").first.click(); p.wait_for_url("**/login"); settle(p)
def api(who, path, method="GET", body=None):
    tok = m.token_for(m.USERS[who]) if who else ""
    h = {"apikey": "x", "Content-Type": "application/json", "Prefer": "return=representation"}
    if tok: h["Authorization"] = "Bearer " + tok
    req = urllib.request.Request(MOCK + "/rest/v1/" + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)
    try: r = urllib.request.urlopen(req); t = r.read(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read(); return e.code, (json.loads(t) if t else None)

# ---------- infrastructure ----------
def port_busy(port):
    with socket.socket() as sk:
        sk.settimeout(0.5); return sk.connect_ex(("127.0.0.1", port)) == 0
for port in (3100, 3001, 54399):
    if port_busy(port): sys.exit(f"port {port} already in use: refusing to run against a stale server")
subprocess.run(["/tmp/resetdb.sh"], capture_output=True)
vals = ",".join(f"('{u['id']}','{u['email']}',now(),'{json.dumps({'full_name': u['name']})}')" for u in m.USERS.values())
sql(f"insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values {vals};")
pg = subprocess.Popen(["/opt/postgrest/postgrest", "/tmp/e2e/pgrst.conf"], stdout=open("/tmp/e2e/pgrst.log", "w"), stderr=subprocess.STDOUT)
m.start(54399)
# Run Next directly (not via npx) in its own process group so the whole tree can be killed.
nx = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-p", "3100"], cwd="/home/claude/qtag", env=env,
                      stdout=open("/tmp/e2e/next2.log", "w"), stderr=subprocess.STDOUT, start_new_session=True)
for url in ("http://127.0.0.1:3001/", BASE + "/"):
    for _ in range(80):
        try: urllib.request.urlopen(url, timeout=1); break
        except urllib.error.HTTPError: break
        except Exception: time.sleep(0.5)

try:
  with sync_playwright() as pw:
    br = pw.chromium.launch(**({"executable_path": os.environ["CHROMIUM_PATH"], "args": ["--no-sandbox", "--disable-dev-shm-usage"]} if os.environ.get("CHROMIUM_PATH") else {}))
    ctx = {k: br.new_context(viewport={"width": 1280, "height": 900}) for k in ("siti", "budi", "cici")}
    mob = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    P = {k: c.new_page() for k, c in ctx.items()}
    siti, budi, cici = P["siti"], P["budi"], P["cici"]
    S = m.USERS["siti"]["id"]

    # ================= Phase 1 regression (auth + profile) on the real stack =================
    C = m.USERS["cici"]["id"]
    rg = br.new_context(viewport={"width": 1280, "height": 900}); rp = rg.new_page()
    resp = rp.goto(BASE + "/"); settle(rp)
    check("landing renders; security headers present", "Capture once." in rp.inner_text("h1") and resp.headers.get("x-frame-options") == "DENY" and "x-powered-by" not in resp.headers)
    for label, c in (("desktop", rg), ("mobile", mob)):
        pgx = c.new_page()
        for path in ("/", "/login", "/register"):
            pgx.goto(BASE + path); settle(pgx); check(f"{path} no horizontal overflow ({label})", overflow(pgx) <= 0, str(overflow(pgx)))
        pgx.close()
    rp.goto(BASE + "/dashboard"); settle(rp); rp.wait_for_selector("#email")
    check("unauthenticated /dashboard -> /login?next=", rp.url.endswith("/login?next=%2Fdashboard"), rp.url)
    rp.evaluate("document.querySelector('#email').closest('form').noValidate = true")
    rp.fill("#email", "nope"); rp.fill("#password", "x"); rp.get_by_role("button", name="Sign in", exact=True).click()
    rp.wait_for_selector("text=Enter a valid email address.")
    check("login: server-side validation keeps the typed email", rp.input_value("#email") == "nope")
    rp.fill("#email", m.USERS["cici"]["email"]); rp.fill("#password", "wrong-password"); rp.get_by_role("button", name="Sign in", exact=True).click()
    rp.wait_for_selector("text=The email or password is incorrect."); check("login: wrong password gives a generic error", True)
    login(rp, "cici", "%2F%2Fevil.com"); rp.wait_for_url("**/dashboard"); settle(rp)
    check("open redirect next=//evil.com is ignored", rp.url == BASE + "/dashboard", rp.url)
    rp.goto(BASE + "/login"); settle(rp)
    check("signed-in user visiting /login is sent to /dashboard", rp.url.endswith("/dashboard"), rp.url)
    rp.goto(BASE + "/profile"); rp.wait_for_selector("#fullName"); rp.fill("#fullName", "Cici Q. Stranger")
    rp.get_by_role("button", name="Save changes").click(); rp.wait_for_selector("text=Profile saved.")
    check("profile name saved in the real database", sql(f"select full_name from profiles where id='{C}'") == "Cici Q. Stranger")
    rp.fill("#fullName", "   "); rp.evaluate("document.querySelector('#fullName').closest('form').noValidate = true")
    rp.get_by_role("button", name="Save changes").click(); rp.wait_for_selector("text=Enter your name."); check("blank profile name rejected", True)
    st, _ = api("cici", f"profiles?id=eq.{C}", "PATCH", {"email": "evil@example.com"})
    check("API: profiles.email is not client-writable (column grant)", st in (401, 403) and sql(f"select email from profiles where id='{C}'") == "cici@example.com", str(st))
    st, _ = api("cici", f"profiles?id=eq.{C}", "PATCH", {"full_name": "x" * 101}); check("API: over-long name is rejected by the constraint", st == 400, str(st))
    rp.get_by_role("button", name="Sign out").first.click(); rp.wait_for_url("**/login"); settle(rp)
    rp.goto(BASE + "/profile"); settle(rp); check("after sign-out /profile redirects to login", "/login" in rp.url, rp.url)
    rp.goto(BASE + "/register?next=%2Finvitations%2Faccept%3Ftoken%3Dabc"); settle(rp); rp.wait_for_selector("#fullName")
    check("register carries a validated next through the form and the login link",
          rp.locator("input[name=next]").first.get_attribute("value") == "/invitations/accept?token=abc"
          and "next=" in (rp.get_by_role("link", name="Sign in").last.get_attribute("href") or ""))
    rp.fill("#fullName", "Budi Test"); rp.fill("#email", "New.User@Example.com"); rp.fill("#password", "password-1"); rp.fill("#confirmPassword", "password-2")
    rp.get_by_role("button", name="Create account").click(); rp.wait_for_selector("text=Passwords don't match."); check("register: mismatch error", True)
    rp.fill("#password", "password-1"); rp.fill("#confirmPassword", "password-1"); rp.get_by_role("button", name="Create account").click()
    rp.wait_for_selector("text=Check your email")
    sp, sb = m.signups[-1] if m.signups else ("", {})
    check("signup: normalised email, name metadata, and callback keeps next",
          sb.get("email") == "new.user@example.com" and sb.get("data", {}).get("full_name") == "Budi Test" and "invitations" in unquote(unquote(sp)), f"{sp} {sb}")
    rp.goto(BASE + "/forgot-password"); settle(rp); rp.wait_for_selector("#email"); rp.fill("#email", "cici@example.com")
    rp.get_by_role("button", name="Send reset link").click(); rp.wait_for_selector("text=a reset link is on its way")
    check("forgot password: generic success and one recover call", len(m.recovers) == 1)
    rp.goto(BASE + "/login"); settle(rp); rp.get_by_role("button", name="Continue with Google").click()
    rp.wait_for_url(MOCK + "/auth/v1/authorize**")
    check("Google: authorize URL has PKCE challenge and callback", "provider=google" in rp.url and "code_challenge=" in rp.url and "auth%2Fcallback" in rp.url, rp.url)
    rp.goto(BASE + "/reset-password"); settle(rp); check("reset-password without a session says the link expired", seen(rp.get_by_role("heading", name="Link expired")))
    rp.goto(BASE + "/auth/callback"); settle(rp); check("callback without a code -> login error", "error=callback" in rp.url and seen(rp.get_by_text("That link is invalid or has expired")), rp.url)

    # ================= owner: create project =================
    login(siti, "siti"); siti.wait_for_url("**/dashboard"); settle(siti)
    check("empty dashboard invites first project", siti.get_by_role("heading", name="Create your first project").is_visible())
    siti.screenshot(path="/tmp/shots/p2-dashboard-empty.png")
    siti.get_by_role("link", name="New project", exact=True).click(); siti.wait_for_url("**/projects/new"); settle(siti)
    siti.wait_for_selector("#name"); siti.evaluate("document.querySelector('#name').closest('form').noValidate = true")
    siti.get_by_role("button", name="Create project").click()
    siti.wait_for_selector("text=Enter a project name.")
    check("blank project name rejected server-side", True)
    siti.fill("#name", "Road Survey"); siti.fill("#description", "Jalan desa inventory.\nSecond line.")
    siti.get_by_role("button", name="Create project").click(); siti.wait_for_url(re.compile(r".*/projects/[0-9a-f-]{36}$")); settle(siti)
    pid = re.search(r"/projects/([0-9a-f-]{36})", siti.url).group(1)
    check("project created, owner badge shown", siti.get_by_role("heading", name="Road Survey").is_visible() and siti.locator("header").get_by_text("Owner", exact=True).is_visible())
    check("overview shows description and creation activity", siti.get_by_text("Jalan desa inventory.").is_visible() and siti.get_by_text("created the project").is_visible())
    check("DB: owner member row + owner_id agree", sql(f"select count(*) from project_members pm join projects p on p.id=pm.project_id where p.id='{pid}' and pm.role='owner' and pm.user_id=p.owner_id") == "1")
    siti.screenshot(path="/tmp/shots/p2-overview.png")

    # ================= dashboard: list, search, sort, pagination =================
    sql(f"with n as (insert into projects (name, owner_id) select 'Bulk '||lpad(g::text,2,'0'), '{S}' from generate_series(1,13) g returning id) "
        f"insert into project_members (project_id,user_id,role) select id,'{S}','owner' from n;")
    siti.goto(BASE + "/dashboard"); settle(siti)
    check("dashboard: 12 cards on page 1 of 2", siti.locator("li > a[href^='/projects/']").count() == 12 and siti.get_by_text("Page 1 of 2").is_visible(), page=siti)
    check("dashboard: owned count = 14", "14" in siti.get_by_role("link", name=re.compile("My projects")).first.inner_text())
    siti.screenshot(path="/tmp/shots/p2-dashboard.png", full_page=True)
    siti.get_by_role("link", name="Next").click()
    try: siti.wait_for_selector("text=Page 2 of 2", timeout=10000)
    except Exception: pass
    check("pagination: page 2 has 2 projects", siti.locator("li > a[href^='/projects/']").count() == 2 and siti.get_by_text("Page 2 of 2").is_visible(), page=siti)
    check("pagination: Previous link returns to page 1", siti.get_by_role("link", name="Previous").is_visible())
    siti.goto(BASE + "/dashboard?page=99"); settle(siti)
    check("page beyond the end redirects to page 1", "page=99" not in siti.url and siti.get_by_text("Page 1 of 2").is_visible(), siti.url)
    siti.fill("input[name=q]", "road"); siti.get_by_role("button", name="Search").click(); settle(siti)
    check("search finds the project", siti.locator("li > a[href^='/projects/']").count() == 1 and siti.get_by_text("Road Survey").first.is_visible())
    siti.fill("input[name=q]", "100%"); siti.get_by_role("button", name="Search").click(); settle(siti)
    check("search with % is literal, no results", siti.get_by_text("No projects match").is_visible())
    siti.goto(BASE + "/dashboard?sort=name"); settle(siti)
    first = siti.locator("li > a[href^='/projects/'] h3").first.inner_text()
    check("sort by name puts 'Bulk 01' first", first == "Bulk 01", first)
    sql("delete from projects where name like 'Bulk %';")

    # ================= settings =================
    siti.goto(f"{BASE}/projects/{pid}/settings"); settle(siti)
    siti.fill("#name", "Road Survey v2"); siti.select_option("#defaultCrs", "EPSG:32749"); siti.select_option("#defaultBasemap", "satellite")
    siti.get_by_role("button", name="Save settings").click(); siti.wait_for_selector("text=Settings saved."); settle(siti)
    check("DB: settings persisted", sql(f"select name||'|'||default_crs||'|'||default_basemap from projects where id='{pid}'") == "Road Survey v2|EPSG:32749|satellite")
    siti.goto(f"{BASE}/projects/{pid}"); settle(siti)
    check("overview reflects settings + activity lists changed fields", siti.get_by_role("heading", name="Road Survey v2").is_visible()
          and siti.get_by_text("UTM zone 49S").is_visible() and siti.get_by_text("name, default crs, default basemap").is_visible())
    siti.screenshot(path="/tmp/shots/p2-settings.png", full_page=False)

    # ================= invitations =================
    siti.goto(f"{BASE}/projects/{pid}/members"); settle(siti)
    check("owner can invite up to admin only (no Owner option)", siti.locator("#inviteRole option").all_inner_texts() == ["Viewer", "Contributor", "Editor", "Admin"])
    siti.fill("#inviteEmail", "siti@example.com"); siti.get_by_role("button", name="Create invitation").click()
    siti.wait_for_selector("text=already a member"); check("inviting an existing member is refused", True)
    siti.evaluate("document.querySelector('#inviteEmail').closest('form').noValidate = true")
    siti.fill("#inviteEmail", "nope"); siti.get_by_role("button", name="Create invitation").click()
    siti.wait_for_selector("text=Enter a valid email address."); check("invalid invite email rejected", True)
    siti.fill("#inviteEmail", "Budi@Example.com"); siti.select_option("#inviteRole", "editor")
    siti.get_by_role("button", name="Create invitation").click(); siti.wait_for_selector("input[aria-label='Invitation link']")
    link = siti.input_value("input[aria-label='Invitation link']")
    check("invitation link shown once with token", "/invitations/accept?token=" in link and len(link.split("token=")[1]) == 64, link)
    check("DB: only the token HASH is stored", sql("select count(*) from project_invitations where token_hash like '%" + link.split("token=")[1][:16] + "%'") == "0")
    siti.goto(f"{BASE}/projects/{pid}/members"); settle(siti)
    check("pending invitation listed with revoke", siti.get_by_text("budi@example.com").is_visible() and siti.get_by_role("button", name=re.compile("Revoke invitation")).is_visible())
    siti.screenshot(path="/tmp/shots/p2-members-owner.png", full_page=True)

    # ================= invitee flow =================
    budi.goto(link); settle(budi)
    check("unauthenticated invitation link goes to login and keeps destination", "/login" in budi.url and "invitations" in budi.url, budi.url)
    budi.fill("#email", m.USERS["budi"]["email"]); budi.fill("#password", m.USERS["budi"]["password"])
    budi.get_by_role("button", name="Sign in", exact=True).click(); budi.wait_for_url("**/invitations/accept**"); settle(budi)
    check("invitation page names project and role", budi.get_by_text("Join “Road Survey v2”").is_visible() and budi.get_by_text("invited as Editor").is_visible())
    budi.screenshot(path="/tmp/shots/p2-invite-accept.png")
    budi.get_by_role("button", name="Accept invitation").click(); budi.wait_for_url(re.compile(r".*/projects/[0-9a-f-]{36}\?notice=joined")); settle(budi)
    check("accepting joins the project with a notice", seen(budi.get_by_text("You joined the project.")) and seen(budi.locator("main header").get_by_text("Editor", exact=True)), page=budi)
    check("editor has no Settings tab", budi.get_by_role("link", name="Settings").count() == 0)
    budi.goto(f"{BASE}/projects/{pid}/settings"); settle(budi)
    check("editor opening /settings is bounced to overview", budi.url.rstrip("/").endswith(pid), budi.url)
    budi.goto(f"{BASE}/projects/{pid}/members"); settle(budi)
    check("editor sees roster but no invite form or controls", budi.get_by_text("Siti Owner").is_visible() and budi.locator("#inviteEmail").count() == 0 and budi.get_by_role("button", name="Update").count() == 0)
    check("editor can leave (own row)", budi.get_by_role("button", name="Leave project").is_visible())
    budi.goto(link); settle(budi)
    check("used invitation link is refused", budi.get_by_text("already been used").first.is_visible())

    # ================= stranger: IDs in URLs and direct API =================
    login(cici, "cici"); cici.wait_for_url("**/dashboard"); settle(cici)
    r = cici.goto(f"{BASE}/projects/{pid}"); settle(cici)
    check("stranger: project URL shows 'can't find' (no leak)", cici.get_by_text("We can’t find that").is_visible() and "Road Survey" not in cici.content())
    for tab in ("members", "settings"):
        cici.goto(f"{BASE}/projects/{pid}/{tab}"); settle(cici)
        check(f"stranger: /{tab} not accessible", cici.get_by_text("We can’t find that").is_visible())
    cici.goto(f"{BASE}/projects/not-a-uuid"); settle(cici)
    check("malformed project id is a 404, not a server error", cici.get_by_text("We can’t find that").is_visible())
    cici.goto(f"{BASE}/invitations/accept?token={link.split('token=')[1]}"); settle(cici)
    check("stranger can't reuse a spent token", cici.get_by_text("already been used").first.is_visible())
    cici.goto(f"{BASE}/invitations/accept?token=garbage"); settle(cici)
    check("garbage token is invalid", cici.get_by_text("isn't valid").first.is_visible())
    check("stranger dashboard shows nothing of the project", "Road Survey" not in (cici.goto(BASE + "/dashboard") and settle(cici) or cici.content()))
    st, rows = api("cici", f"projects?id=eq.{pid}"); check("API: stranger reads no project by id", st == 200 and rows == [], f"{st} {rows}")
    st, rows = api("cici", f"project_members?project_id=eq.{pid}"); check("API: stranger reads no members", st == 200 and rows == [], f"{st} {rows}")
    st, rows = api("cici", "project_invitations?select=id"); check("API: stranger reads no invitations", st == 200 and rows == [], f"{st} {rows}")
    st, rows = api("siti", "project_invitations?select=token_hash"); check("API: even the owner cannot read token hashes", st in (401, 403), f"{st}")
    st, rows = api("cici", f"profiles?id=eq.{S}"); check("API: stranger cannot read owner's profile", rows == [], f"{st} {rows}")
    st, _ = api("cici", f"projects?id=eq.{pid}", "PATCH", {"name": "pwned"}); check("API: stranger PATCH has no effect", sql(f"select name from projects where id='{pid}'") == "Road Survey v2")
    st, _ = api("budi", f"projects?id=eq.{pid}", "PATCH", {"name": "pwned"}); check("API: editor PATCH has no effect", sql(f"select name from projects where id='{pid}'") == "Road Survey v2")
    api("budi", f"projects?id=eq.{pid}", "DELETE"); check("API: editor DELETE has no effect", sql(f"select count(*) from projects where id='{pid}'") == "1")
    st, body = api("cici", "rpc/change_member_role", "POST", {"p_project_id": pid, "p_user_id": m.USERS["budi"]["id"], "p_role": "admin"})
    check("API: stranger cannot change roles", st == 403 and body and body.get("message") == "forbidden", f"{st} {body}")
    st, body = api("budi", "rpc/change_member_role", "POST", {"p_project_id": pid, "p_user_id": m.USERS["budi"]["id"], "p_role": "admin"})
    check("API: editor cannot promote self", st == 403, f"{st} {body}")
    st, body = api("budi", "rpc/create_invitation", "POST", {"p_project_id": pid, "p_email": "z@example.com", "p_role": "viewer"})
    check("API: editor cannot invite", st == 403 and body.get("message") == "forbidden", f"{st} {body}")
    st, body = api("siti", "project_members", "POST", {"project_id": pid, "user_id": m.USERS["cici"]["id"], "role": "owner"})
    check("API: even the owner cannot insert members directly", st in (401, 403), f"{st} {body}")
    st, body = api(None, "projects"); check("API: anonymous is refused", st in (401, 403), f"{st}")

    # ================= admin delegation =================
    siti.goto(f"{BASE}/projects/{pid}/members"); settle(siti)
    row = siti.locator("li", has_text="Budi Santoso")
    row.locator("select[name=role]").select_option("admin"); row.get_by_role("button", name="Update").click()
    siti.wait_for_selector("text=Role updated."); check("owner promotes editor to admin", sql(f"select role from project_members where user_id='{m.USERS['budi']['id']}'") == "admin")
    budi.goto(f"{BASE}/projects/{pid}/settings"); settle(budi)
    check("admin sees settings but not delete/transfer", budi.get_by_role("button", name="Save settings").is_visible()
          and budi.get_by_text("Delete project").count() == 0 and budi.get_by_text("Transfer ownership").count() == 0)
    budi.goto(f"{BASE}/projects/{pid}/members"); settle(budi)
    check("admin cannot appoint admins or owners", budi.locator("#inviteRole option").all_inner_texts() == ["Viewer", "Contributor", "Editor"])
    check("admin has no controls on the owner row", budi.locator("li", has_text="Siti Owner").get_by_role("button", name="Update").count() == 0)
    budi.goto(f"{BASE}/projects/{pid}/settings"); settle(budi)
    budi.get_by_role("button", name="Archive project").click(); budi.wait_for_selector("text=Project archived."); settle(budi)
    check("admin archives the project", sql(f"select archived_at is not null from projects where id='{pid}'") == "t")
    siti.goto(BASE + "/dashboard?scope=archived"); settle(siti)
    check("archived project appears under Archived", siti.get_by_text("Road Survey v2").first.is_visible() and siti.get_by_text("Archived", exact=True).count() >= 1)
    budi.goto(f"{BASE}/projects/{pid}/settings"); settle(budi)
    budi.get_by_role("button", name="Restore project").click(); budi.wait_for_selector("text=Project restored.")
    check("admin restores the project", sql(f"select archived_at is null from projects where id='{pid}'") == "t")

    # ================= leave, re-invite, transfer, delete =================
    budi.goto(f"{BASE}/projects/{pid}/members"); settle(budi)
    budi.get_by_role("button", name="Leave project").click(); budi.wait_for_url("**/dashboard?notice=left_project"); settle(budi)
    check("leaving shows a notice and removes access", seen(budi.get_by_text("You left the project.")) and sql(f"select count(*) from project_members where user_id='{m.USERS['budi']['id']}'") == "0", page=budi)
    siti.goto(f"{BASE}/projects/{pid}/members"); settle(siti)
    siti.fill("#inviteEmail", "budi@example.com"); siti.select_option("#inviteRole", "viewer"); siti.get_by_role("button", name="Create invitation").click()
    siti.wait_for_selector("input[aria-label='Invitation link']"); link2 = siti.input_value("input[aria-label='Invitation link']")
    budi.goto(link2); settle(budi); budi.get_by_role("button", name="Accept invitation").click(); budi.wait_for_url(re.compile(r".*notice=joined")); settle(budi)
    siti.goto(f"{BASE}/projects/{pid}/settings"); settle(siti)
    check("owner sees transfer and delete", siti.get_by_text("Transfer ownership").first.is_visible() and siti.get_by_role("heading", name="Delete project").count() + siti.get_by_text("Delete project").count() > 0)
    siti.select_option("#newOwnerId", label=re.compile("Budi")) if False else siti.select_option("#newOwnerId", value=m.USERS["budi"]["id"])
    siti.get_by_role("button", name="Transfer ownership").last.click()
    check("transfer requires the confirmation tick (browser blocks)", sql(f"select owner_id from projects where id='{pid}'") == S)
    siti.check("input[name=confirm]"); siti.get_by_role("button", name="Transfer ownership").last.click()
    siti.wait_for_selector("text=Ownership transferred"); settle(siti)
    check("ownership transferred; old owner is admin", sql(f"select owner_id from projects where id='{pid}'") == m.USERS["budi"]["id"]
          and sql(f"select role from project_members where user_id='{S}' and project_id='{pid}'") == "admin")
    siti.goto(f"{BASE}/projects/{pid}/settings"); settle(siti)
    check("former owner no longer sees delete", siti.get_by_text("Delete project").count() == 0)
    budi.goto(f"{BASE}/projects/{pid}/settings"); settle(budi)
    btn = budi.get_by_role("button", name="Delete project permanently")
    check("delete button disabled until the name is typed", btn.is_disabled())
    budi.fill("#confirmName", "wrong name"); check("still disabled for a wrong name", btn.is_disabled())
    budi.fill("#confirmName", "Road Survey v2"); check("enabled when the name matches", btn.is_enabled())
    btn.click(); budi.wait_for_url("**/dashboard?notice=project_deleted"); settle(budi)
    check("project deleted with notice; cascade clears rows", seen(budi.get_by_text("The project was deleted."))
          and sql(f"select (select count(*) from projects where id='{pid}') + (select count(*) from project_members where project_id='{pid}') + (select count(*) from activity_logs where project_id='{pid}') + (select count(*) from project_invitations where project_id='{pid}')") == "0", page=budi)

    # ================= mobile layout =================
    B = m.USERS["budi"]["id"]
    mpid = sql(f"with p as (insert into projects (name, description, owner_id) values ('Mobile Check', 'Layout review project', '{S}') returning id), "
               f"o as (insert into project_members (project_id,user_id,role) select id,'{S}','owner' from p returning project_id), "
               f"b as (insert into project_members (project_id,user_id,role) select id,'{B}','editor' from p returning project_id) select id from p;").split()[0]
    mp = mob.new_page(); login(mp, "siti"); mp.wait_for_url("**/dashboard"); settle(mp)
    for path, name in (("/dashboard", "dashboard"), (f"/projects/{mpid}", "project overview"), (f"/projects/{mpid}/members", "members"),
                       (f"/projects/{mpid}/settings", "settings"), ("/projects/new", "new project")):
        mp.goto(BASE + path); settle(mp); mp.wait_for_selector("h1")
        check(f"mobile {name}: no horizontal overflow", overflow(mp) <= 0, str(overflow(mp)))
        mp.screenshot(path=f"/tmp/shots/p2-mobile-{name.replace(' ', '-')}.png", full_page=True)
    mp.goto(f"{BASE}/projects/{mpid}/members"); settle(mp)
    sel = mp.locator("li", has_text="Budi Santoso").locator("select[name=role]")
    box = sel.bounding_box(); ubox = mp.locator("li", has_text="Budi Santoso").get_by_role("button", name="Update").bounding_box()
    check("mobile member controls are touch-sized and inside the viewport", box and ubox and box["height"] >= 44 and ubox["height"] >= 36 and ubox["x"] + ubox["width"] <= 390, f"{box} {ubox}")
    br.close()
finally:
    try: os.killpg(nx.pid, signal.SIGTERM)
    except ProcessLookupError: pass
    pg.terminate()

fails = [n for n, ok in results if not ok]
print(f"\n{len(results)-len(fails)}/{len(results)} checks passed")
if fails:
    print("FAILED:", fails); print(open("/tmp/e2e/next2.log").read()[-1800:]); print(open("/tmp/e2e/pgrst.log").read()[-600:])
