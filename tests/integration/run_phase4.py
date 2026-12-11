"""Phase 4 in a real browser: survey fields, GPS capture and recording, photos, roles, phone layout.

Real Next.js app -> supabase-js -> real PostgREST -> real PostgreSQL + PostGIS, in Chromium with real WebGL, real canvas/WebP encoding and
Playwright's emulated geolocation. Faked: the login endpoint and Supabase Storage (mock_stack.py). The Storage stand-in keeps the files in
memory but forwards every operation to storage.objects through PostgREST as the caller, so the migration's real policies decide access.

Usage: python3 run_phase4.py [fields] [survey] [gps] [photos] [phone]     (default: all). Run setup_sandbox.sh first.
Environment: CHROMIUM_PATH=/tmp/chromium (a Chromium binary), see README."""
import sys; sys.path.insert(0, "/tmp/e2e")
from p3_common import *                       # Stack, check, sql, seen, login, open_map, make_project, readout, ... (and `m` = mock_stack)
from playwright.sync_api import sync_playwright
import io, math, random
from PIL import Image

CHROME = os.environ.get("CHROMIUM_PATH")
LAUNCH = dict(args=GL_ARGS + ["--no-sandbox", "--use-gl=angle", "--disable-dev-shm-usage"])
if CHROME: LAUNCH["executable_path"] = CHROME
SECTIONS = [a for a in sys.argv[1:] if not a.startswith("-")] or ["fields", "survey", "gps", "photos", "phone"]
HERE = os.path.dirname(os.path.abspath(__file__))
SITI = (-7.5561, 110.8243)                      # Surakarta

# --------------------------------------------------------------------------------------------------------- helpers
def layer_btn(page, name): return page.get_by_role("button", name=re.compile(rf"^{name}\b")).first
def tool(page, name): page.get_by_role("button", name=name).click()
def wait_zoom(page, z=15.5):
    for _ in range(60):
        if readout(page)[2] >= z: return True
        page.wait_for_timeout(200)
    return False
def goto_place(page, lat=SITI[0], lng=SITI[1]):
    page.fill("#map-search", f"{lat}, {lng}"); page.keyboard.press("Enter"); return wait_zoom(page, 15.9)
def new_page(br, who=None, geo=None, viewport=(1280, 900), init_script=None, **kw):
    opts = dict(viewport={"width": viewport[0], "height": viewport[1]}, **kw)
    if geo: opts.update(permissions=["geolocation"], geolocation=geo)
    ctx = br.new_context(**opts)
    if init_script: ctx.add_init_script(init_script)
    page = ctx.new_page(); page.errs = []
    page.on("console", lambda msg: page.errs.append(msg.text[:200]) if msg.type == "error" else None)
    page.on("pageerror", lambda e: page.errs.append("PAGEERROR " + str(e)[:200]))
    if who: login(page, who)
    return ctx, page
def jsn(q): return json.loads(sql(q) or "null")
def props(pid, title): return jsn(f"select properties::text from features where project_id='{pid}' and title='{title}'")
def layer_id(pid, name): return sql(f"select id from layers where project_id='{pid}' and name='{name}'")
def add_layers(pid, spec=(("Points", "Point"), ("Roads", "LineString"), ("Plots", "Polygon"))):
    for n, t in spec: sql(f"insert into layers (project_id, name, geometry_type) values ('{pid}', '{n}', '{t}')")
def add_field(pid, key, name, type_, layer=None, required=False, options=None):
    lid = f"'{layer_id(pid, layer)}'" if layer else "null"
    opts = f"'{json.dumps(options or [])}'::jsonb"
    sql(f"insert into custom_fields (project_id, layer_id, name, field_key, field_type, required, options) values ('{pid}', {lid}, '{name}', '{key}', '{type_}', {str(required).lower()}, {opts})")
def draw_point(page, layer, xy=(560, 420)):
    layer_btn(page, layer).click(); tool(page, "Add point"); page.mouse.click(*xy)
    return seen(page.get_by_role("heading", name="New point"))
def select_by_search(page, text, title):
    page.fill("#map-search", text); page.get_by_role("button", name=re.compile(title)).click()
    return seen(page.get_by_test_id("feature-title"))
def hav(a, b):
    R = 6371008.8; dl = math.radians(b[0] - a[0]); dn = math.radians(b[1] - a[1])
    h = math.sin(dl / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dn / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))
def leg(a, b, step_m=3.0):
    n = max(1, round(hav(a, b) / step_m)); return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
def metres(dlat=0.0, dlng=0.0, at=SITI): return (at[0] + dlat / 110_570, at[1] + dlng / (111_320 * math.cos(math.radians(at[0]))))
def walk(ctx, page, pts, accuracy=5, dt=330):
    for lat, lng in pts:
        ctx.set_geolocation({"latitude": lat, "longitude": lng, "accuracy": accuracy}); page.wait_for_timeout(dt)
def gps_points(page): return int(page.locator("[data-testid=gps-points]").inner_text())
def no_errors(page, label, allow=()):
    bad = [e for e in page.errs if not any(a in e for a in allow)]
    check(f"no console or page errors: {label}", not bad, "; ".join(bad[:3]))

# What Safari before 17 does: asked for WebP, a canvas silently returns PNG. The app must notice and fall back to JPEG.
NO_WEBP_ENCODER = """
(() => {
  const swap = (t) => (t === 'image/webp' ? 'image/png' : t);
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, type, q) { return toBlob.call(this, cb, swap(type), q); };
  if (typeof OffscreenCanvas !== 'undefined') {
    const conv = OffscreenCanvas.prototype.convertToBlob;
    OffscreenCanvas.prototype.convertToBlob = function (o) { return conv.call(this, o ? { ...o, type: swap(o.type) } : o); };
  }
})();
"""
def make_images():
    d = "/tmp/p4files"; os.makedirs(d, exist_ok=True)
    Image.frombytes("RGB", (3000, 2000), random.Random(7).randbytes(3000 * 2000 * 3)).save(f"{d}/noise.png")        # ~18 MB, incompressible
    a = Image.new("RGB", (800, 400), (220, 30, 30)); a.paste((30, 30, 220), (400, 0, 800, 400))                        # left red, right blue
    ex = Image.Exif(); ex[0x0112] = 6                                                                                  # "rotate 90 deg clockwise to view"
    gps = ex.get_ifd(0x8825); gps[1] = "S"; gps[2] = (7.0, 33.0, 22.0); gps[3] = "E"; gps[4] = (110.0, 49.0, 27.0)     # the camera's own position
    a.save(f"{d}/rotated_gps.jpg", exif=ex, quality=92)
    back = Image.open(f"{d}/rotated_gps.jpg").getexif()
    assert back.get(0x0112) == 6 and back.get_ifd(0x8825).get(2), "test image must really carry rotation and GPS metadata"
    Image.new("RGB", (640, 480), (40, 160, 90)).save(f"{d}/small.jpg", quality=90)
    open(f"{d}/photo.heic", "wb").write(b"\x00\x00\x00\x18ftypheic" + os.urandom(200))
    open(f"{d}/corrupt.jpg", "wb").write(b"this is not an image at all")
    open(f"{d}/notes.pdf", "wb").write(b"%PDF-1.4 not a photo")
    return d

# --------------------------------------------------------------------------------------------------------- sections
def s_fields(br):
    print("\n=== survey fields page ===")
    pid = make_project(name="Fields Test", members={"budi": "contributor", "cici": "viewer"}); add_layers(pid)
    ctx, p = new_page(br, "siti")
    p.goto(f"{BASE}/projects/{pid}")
    check("owner sees the Fields tab", seen(p.get_by_role("link", name="Fields", exact=True)), page=p)
    p.get_by_role("link", name="Fields", exact=True).click(); p.wait_for_url("**/fields")
    check("fields page loads empty with guidance", seen(p.get_by_role("heading", name="Survey fields").first) and seen(p.get_by_text("No survey fields yet")), page=p)

    form = p.get_by_role("form", name="Add a survey field")
    p.fill("#nf-name", "Tree species")
    check("the key is suggested from the name", p.input_value("#nf-key") == "tree_species", p.input_value("#nf-key"))
    form.get_by_role("button", name="Add field").click()
    check("a text field is added and listed", seen(p.locator("[data-testid=field-row][data-field=tree_species]")), page=p)
    check("DB: key, type, not required, all layers", sql(f"select field_type||'|'||required||'|'||coalesce(layer_id::text,'-') from custom_fields where project_id='{pid}' and field_key='tree_species'") == "text|false|-")

    p.fill("#nf-name", "Condition"); p.select_option("#nf-type", "select"); p.select_option("#nf-layer", "Points")
    check("choices box appears for choice types", seen(p.locator("#nf-options")))
    p.fill("#nf-options", "good\nfair\npoor"); form.get_by_role("button", name="Add field").click()
    seen(p.locator("[data-field=condition]"))
    check("DB: choice field scoped to one layer with its options", sql(f"select options::text||'|'||(layer_id='{layer_id(pid, 'Points')}') from custom_fields where project_id='{pid}' and field_key='condition'") == '["good", "fair", "poor"]|true')

    p.fill("#nf-name", "Empty choices"); p.select_option("#nf-type", "select"); form.get_by_role("button", name="Add field").click()
    check("a choice field without choices is refused with a clear message", seen(p.get_by_text("Add at least one choice")) and sql(f"select count(*) from custom_fields where project_id='{pid}' and field_key='empty_choices'") == "0", page=p)
    p.fill("#nf-options", "a\na"); form.get_by_role("button", name="Add field").click()
    check("duplicate choices are refused", seen(p.get_by_text("Each choice must be different")), page=p)
    p.select_option("#nf-type", "text"); p.fill("#nf-name", "Again"); p.fill("#nf-key", "tree_species"); form.get_by_role("button", name="Add field").click()
    check("a key already in use is refused, naming the problem", seen(p.get_by_text("already exists")), page=p)
    p.fill("#nf-key", "Bad Key"); form.get_by_role("button", name="Add field").click()
    check("an invalid key is refused", seen(p.get_by_text("lowercase")), page=p)

    p.fill("#nf-name", "Trunks"); p.fill("#nf-key", "trunks"); p.select_option("#nf-type", "integer"); p.select_option("#nf-layer", ""); p.get_by_label("Required when saving a feature").last.check()
    form.get_by_role("button", name="Add field").click(); seen(p.locator("[data-field=trunks]"))
    check("DB: required whole-number field", sql(f"select field_type||'|'||required from custom_fields where project_id='{pid}' and field_key='trunks'") == "integer|true")
    check("fields are listed in creation order", p.locator("[data-testid=field-row]").evaluate_all("els => els.map(e => e.dataset.field)") == ["tree_species", "condition", "trunks"])

    row = p.locator("[data-testid=field-row][data-field=trunks]"); row.get_by_role("button", name="Edit").click()
    row.get_by_label("Name").fill("Trunk count"); row.get_by_label("Required when saving a feature").uncheck(); row.get_by_role("button", name="Save").click()
    check("a field can be renamed and made optional; its key stays", seen(p.get_by_text("Trunk count")) and sql(f"select name||'|'||required||'|'||field_key from custom_fields where project_id='{pid}' and field_key='trunks'") == "Trunk count|false|trunks", page=p)
    row = p.locator("[data-field=condition]"); row.get_by_role("button", name="Edit").click(); row.get_by_label("Choices").fill("good\nfair\npoor\ndead"); row.get_by_role("button", name="Save").click()
    seen(p.get_by_text("good · fair · poor · dead"))
    check("choices can be extended", sql(f"select options::text from custom_fields where project_id='{pid}' and field_key='condition'") == '["good", "fair", "poor", "dead"]')

    p.fill("#nf-name", "Temp"); form.get_by_role("button", name="Add field").click(); seen(p.locator("[data-field=temp]"))
    t = p.locator("[data-field=temp]"); t.get_by_role("button", name="Delete…").click()
    check("deleting asks for confirmation first", seen(t.get_by_text("Delete this field?")) and sql(f"select count(*) from custom_fields where project_id='{pid}' and field_key='temp'") == "1")
    t.get_by_role("button", name="Keep").click(); check("Keep cancels the deletion", sql(f"select count(*) from custom_fields where project_id='{pid}' and field_key='temp'") == "1")
    t.get_by_role("button", name="Delete…").click(); t.get_by_role("button", name="Delete field").click()
    check("an admin-level user deletes a field", seen(p.get_by_text("Values already saved on features are kept")) and sql(f"select count(*) from custom_fields where project_id='{pid}' and field_key='temp'") == "0", page=p)
    p.reload(); check("fields persist after reload", p.locator("[data-testid=field-row]").count() == 3, str(p.locator("[data-testid=field-row]").count()))
    no_errors(p, "fields page")

    for who in ("budi", "cici"):
        c2, q = new_page(br, who); q.goto(f"{BASE}/projects/{pid}")
        check(f"{who} (below editor) has no Fields tab", seen(q.get_by_role("link", name="Map", exact=True)) and q.get_by_role("link", name="Fields", exact=True).count() == 0, page=q)
        q.goto(f"{BASE}/projects/{pid}/fields"); q.wait_for_load_state("networkidle")
        check(f"{who} is sent away from the fields page", not q.url.rstrip("/").endswith("/fields"), q.url)
        c2.close()
    ctx.close()

def s_survey(br):
    print("\n=== survey values in the feature forms ===")
    pid = make_project(name="Survey Test", members={"budi": "contributor", "cici": "viewer"}); add_layers(pid)
    add_field(pid, "species", "Species", "text"); add_field(pid, "condition", "Condition", "select", "Points", options=["good", "fair", "poor"])
    add_field(pid, "trunks", "Trunks", "integer", "Points", required=True); add_field(pid, "planted", "Planted", "date"); add_field(pid, "protected", "Protected", "boolean")
    add_field(pid, "issues", "Issues", "multiselect", options=["leaning", "pests", "dead wood"]); add_field(pid, "height", "Height (m)", "decimal"); add_field(pid, "ref_url", "Reference", "url", "Roads")
    ctx, p = new_page(br, "siti"); open_map(p, pid); goto_place(p)
    check("new point opens the form", draw_point(p, "Points"), page=p)
    check("survey section appears with the layer's fields", seen(p.get_by_role("heading", name="Survey")) and p.locator("[data-field=trunks]").count() >= 1 and p.locator("[data-field=condition]").count() >= 1, page=p)
    check("a field scoped to another layer is not shown", p.locator("[data-field=ref_url]").count() == 0)
    check("required fields are marked", p.get_by_text("Trunks *").count() >= 1)

    p.fill("#draft-title", "Tree 1"); p.fill("#draft-description", "Teak tree"); p.get_by_role("button", name="Save feature").click()
    check("required field blocks saving, with the message at the field", seen(p.get_by_text("This field is required.")) and sql(f"select count(*) from features where project_id='{pid}'") == "0", page=p)
    check("a summary tells the user to look at the highlighted fields", p.get_by_text("Check the highlighted survey fields").count() == 1)
    p.fill("#draft-f-trunks", "2.5"); p.get_by_role("button", name="Save feature").click()
    check("a decimal in a whole-number field is refused", seen(p.get_by_text("Enter a whole number.")) and sql("select count(*) from features") == "0", page=p)
    p.fill("#draft-f-trunks", "2"); check("fixing a field clears its error", p.get_by_text("Enter a whole number.").count() == 0)
    p.fill("#draft-f-species", "Teak"); p.select_option("#draft-f-condition", "good"); p.fill("#draft-f-planted", "2020-03-01"); p.select_option("#draft-f-protected", "true")
    p.get_by_label("pests").check(); p.get_by_label("leaning").check(); p.fill("#draft-f-height", "12.5")
    p.get_by_role("button", name="Save feature").click()
    check("saved feature shows its survey values", seen(p.get_by_test_id("survey-values")), page=p)
    vals = p.get_by_test_id("survey-values").inner_text()
    check("values are formatted for reading", all(s in vals for s in ("Teak", "good", "2", "1 Mar 2020", "Yes", "12.5")) and "leaning, pests" in vals or "pests, leaning" in vals, vals)
    check("DB: values stored with their real JSON types", props(pid, "Tree 1") == {"species": "Teak", "condition": "good", "trunks": 2, "planted": "2020-03-01", "protected": True, "issues": ["leaning", "pests"], "height": 12.5} or props(pid, "Tree 1") == {"species": "Teak", "condition": "good", "trunks": 2, "planted": "2020-03-01", "protected": True, "issues": ["pests", "leaning"], "height": 12.5}, str(props(pid, "Tree 1")))

    # an imported attribute arrives while the feature is open in this browser: saving from the stale copy must not erase it
    sql(f"update features set properties = properties || '{{\"legacy_id\": \"A-7\"}}'::jsonb where project_id='{pid}'")
    p.get_by_role("button", name="Edit details").click()
    check("edit form is pre-filled from the stored values", p.input_value("#edit-f-species") == "Teak" and p.input_value("#edit-f-trunks") == "2" and p.input_value("#edit-f-height") == "12.5" and p.get_by_label("pests").is_checked(), page=p)
    p.fill("#edit-f-species", "Pine"); p.fill("#edit-f-height", ""); p.get_by_role("button", name="Save", exact=True).click()
    check("saving from a stale copy is refused with an explanation", seen(p.get_by_text("Someone else changed this feature")), page=p)
    check("...and nothing was overwritten (the new key and the old values are intact)", props(pid, "Tree 1")["legacy_id"] == "A-7" and props(pid, "Tree 1")["species"] == "Teak" and props(pid, "Tree 1")["height"] == 12.5, str(props(pid, "Tree 1")))
    check("the form is replaced by the current version of the feature", seen(p.get_by_test_id("survey-values")) and p.locator("#edit-f-species").count() == 0, page=p)
    p.get_by_role("button", name="Edit details").click(); p.fill("#edit-f-species", "Pine"); p.fill("#edit-f-height", ""); p.get_by_role("button", name="Save", exact=True).click(); seen(p.get_by_test_id("survey-values"))
    after = props(pid, "Tree 1")
    check("editing from the current copy changes the value and removes a cleared one", after["species"] == "Pine" and "height" not in after, str(after))
    check("keys no field defines (imported attributes) survive an edit", after.get("legacy_id") == "A-7" and after["trunks"] == 2, str(after))
    p.get_by_role("button", name="Edit details").click(); p.fill("#edit-f-species", "Pine2"); p.get_by_role("button", name="Save", exact=True).click(); seen(p.get_by_text("Details saved"))
    check("saving twice in a row from the same screen is not mistaken for a conflict", props(pid, "Tree 1")["species"] == "Pine2" and p.get_by_text("Someone else changed this feature").count() == 0, page=p)
    p.get_by_role("button", name="Edit details").click(); p.fill("#edit-f-species", "Pine"); p.get_by_role("button", name="Save", exact=True).click(); seen(p.get_by_text("Details saved"))

    add_field(pid, "owner_name", "Owner", "text", "Points", required=True)       # a field becomes required after the feature exists
    p.reload(); open_map(p, pid); goto_place(p); select_by_search(p, "teak", "Tree 1")
    p.get_by_role("button", name="Edit details").click(); p.fill("#edit-title", "Tree 1 (teak)"); p.get_by_role("button", name="Save", exact=True).click()
    check("a feature saved before a field became required can still be retitled", seen(p.get_by_test_id("feature-title")) and fv(p, "[data-testid=feature-title]") == "Tree 1 (teak)" and sql(f"select title from features where project_id='{pid}'") == "Tree 1 (teak)", page=p)
    p.get_by_role("button", name="Edit details").click(); p.fill("#edit-f-species", "Oak"); p.get_by_role("button", name="Save", exact=True).click()
    check("changing survey values then enforces the new required field", seen(p.get_by_text("This field is required.")) and props(pid, "Tree 1 (teak)")["species"] == "Pine", page=p)
    p.fill("#edit-f-owner_name", "Perhutani"); p.get_by_role("button", name="Save", exact=True).click(); seen(p.get_by_test_id("survey-values"))
    check("...and saving works once it is filled", props(pid, "Tree 1 (teak)")["owner_name"] == "Perhutani" and props(pid, "Tree 1 (teak)")["species"] == "Oak")
    p.get_by_role("button", name="Edit details").click(); p.fill("#edit-f-species", "x" * 10); p.get_by_role("button", name="Cancel").click()
    check("cancelling an edit keeps the stored values", props(pid, "Tree 1 (teak)")["species"] == "Oak")

    # roads layer: its own field, link rendering
    layer_btn(p, "Roads").click(); tool(p, "Draw line")
    for xy in [(620, 300), (720, 330), (800, 300)]: p.mouse.click(*xy); p.wait_for_timeout(120)
    tool(p, "Finish"); p.wait_for_timeout(300)
    check("a line form shows the road-only field and not the point-only ones", p.locator("[data-field=ref_url]").count() >= 1 and p.locator("[data-field=trunks]").count() == 0, page=p)
    p.fill("#draft-title", "Main road"); p.fill("#draft-f-ref_url", "javascript:alert(1)"); p.get_by_role("button", name="Save feature").click()
    check("a javascript: link is refused", seen(p.get_by_text("starting with http")) and sql("select count(*) from features where title='Main road'") == "0", page=p)
    p.fill("#draft-f-ref_url", "https://example.com/roads/1"); p.get_by_role("button", name="Save feature").click(); seen(p.get_by_test_id("survey-values"))
    link = p.get_by_test_id("survey-values").get_by_role("link")
    check("a saved link opens safely in a new tab", link.get_attribute("href") == "https://example.com/roads/1" and link.get_attribute("target") == "_blank" and "noopener" in (link.get_attribute("rel") or ""), page=p)
    no_errors(p, "survey forms")

    c2, v = new_page(br, "cici"); open_map(v, pid); goto_place(v)
    check("viewer reads survey values but has no edit actions", select_by_search(v, "teak", "Tree 1") and seen(v.get_by_test_id("survey-values")) and "Perhutani" in v.get_by_test_id("survey-values").inner_text() and v.get_by_role("button", name="Edit details").count() == 0, page=v)
    check("viewer has no GPS or drawing controls", v.get_by_role("group", name="GPS").count() == 0 and v.get_by_role("button", name="Add point").count() == 0)
    no_errors(v, "viewer")
    c2.close(); ctx.close()

def s_gps(br):
    print("\n=== GPS capture and recording ===")
    pid = make_project(name="GPS Test", members={"budi": "contributor", "cici": "viewer"}); add_layers(pid)
    ctx, p = new_page(br, "siti", geo={"latitude": SITI[0], "longitude": SITI[1], "accuracy": 5})
    open_map(p, pid); layer_btn(p, "Points").click()
    pt = p.get_by_role("button", name="Capture my position as a point")
    tool(p, "Add point")
    check("while drawing, the GPS panel is out of the way (it would cover the map being drawn on)", p.get_by_role("group", name="GPS").count() == 0, page=p)
    tool(p, "Cancel drawing")
    check("...and it comes back when drawing ends", seen(p.get_by_role("group", name="GPS")) and pt.is_enabled(), page=p)

    pt.click()
    check("good reading: the form opens with the GPS details", seen(p.get_by_role("heading", name="New point")) and "Good" in p.get_by_test_id("gps-draft-info").inner_text() and "±5 m" in p.get_by_test_id("gps-draft-info").inner_text(), page=p)
    check("the draft position is the emulated device position", f"{SITI[0]:.6f}" in p.locator("form").filter(has_text="Position").inner_text())
    def apart(box_testid, left_text, right_text):
        """The two pieces of text are separate elements with a visible gap between them (not run together)."""
        la = p.get_by_test_id(box_testid).locator("span", has_text=left_text); lb = p.get_by_test_id(box_testid).locator("span", has_text=right_text)
        if la.count() == 0 or lb.count() == 0: return False
        a, b = la.first.bounding_box(), lb.first.bounding_box()
        return bool(a and b and b["x"] - (a["x"] + a["width"]) >= 3)
    check("draft: 'GPS reading' and its accuracy are visibly separate", apart("gps-draft-info", "GPS reading", "±5 m"), page=p)
    p.fill("#draft-title", "GPS tree"); p.get_by_role("button", name="Save feature").click(); seen(p.get_by_test_id("gps-info"))
    check("details: 'Captured with GPS' and its accuracy are visibly separate", apart("gps-info", "Captured with GPS", "±5 m"), page=p)
    row = sql(f"select source||'|'||gps_accuracy_m||'|'||round(extensions.st_x(geometry)::numeric,5)||'|'||round(extensions.st_y(geometry)::numeric,5)||'|'||(captured_at is not null) from features where title='GPS tree'")
    check("DB: GPS provenance, accuracy and exact position stored", row == f"gps|5.0|{SITI[1]:.5f}|{SITI[0]:.5f}|true" or row == f"gps|5|{SITI[1]:.5f}|{SITI[0]:.5f}|true", row)
    check("details show how it was captured", "±5 m" in p.get_by_test_id("gps-info").inner_text() and "Captured with GPS" in p.get_by_test_id("gps-info").inner_text())

    ctx.set_geolocation({"latitude": SITI[0] + 0.0004, "longitude": SITI[1], "accuracy": 45}); layer_btn(p, "Points").click(); pt.click()
    check("poor reading: it keeps waiting and says how good it is", seen(p.get_by_test_id("gps-locating")) and "±45 m" in p.get_by_test_id("gps-locating").inner_text() and "Poor" in p.get_by_test_id("gps-locating").inner_text(), page=p)
    p.get_by_role("button", name="Use this position").click()
    check("the user can take the best reading so far; the draft warns about it", seen(p.get_by_role("heading", name="New point")) and "Poor" in p.get_by_test_id("gps-draft-info").inner_text() and "tens of metres" in p.get_by_test_id("gps-draft-info").inner_text(), page=p)
    check("the user is told it did not reach the target", p.get_by_text("didn't reach the accuracy target").count() == 1)
    p.get_by_role("button", name="Discard").click()
    check("discarding saves nothing", sql(f"select count(*) from features where project_id='{pid}'") == "1" and p.get_by_role("button", name="Capture my position as a point").is_visible())

    ctx.set_geolocation({"latitude": SITI[0] + 0.0008, "longitude": SITI[1], "accuracy": 40}); pt.click(); seen(p.get_by_test_id("gps-locating"))
    ctx.set_geolocation({"latitude": SITI[0] + 0.0008, "longitude": SITI[1] + 0.00001, "accuracy": 8})
    check("a better reading arrives: capture completes by itself", seen(p.get_by_role("heading", name="New point"), 6000) and "±8 m" in p.get_by_test_id("gps-draft-info").inner_text(), page=p)
    p.get_by_role("button", name="Discard").click()
    pt.click(); seen(p.get_by_test_id("gps-locating")) or None
    ctx.set_geolocation({"latitude": SITI[0] + 0.001, "longitude": SITI[1], "accuracy": 3}); seen(p.get_by_role("heading", name="New point"), 6000); p.get_by_role("button", name="Discard").click()

    # ---- recording a line
    layer_btn(p, "Roads").click(); ctx.set_geolocation({"latitude": SITI[0], "longitude": SITI[1], "accuracy": 5})
    p.get_by_role("button", name="Record a line by walking or driving").click()
    check("recording panel opens; drawing tools are hidden while it runs", seen(p.get_by_test_id("gps-recording")) and p.get_by_role("button", name="Add point").count() == 0, page=p)
    check("Finish is disabled until there are two readings", p.get_by_role("button", name="Finish and save").is_disabled())
    pts = []
    for d in range(1, 13): pts.append(metres(d * 3.2, 0))                   # 12 steps north, 3.2 m each
    walk(ctx, p, pts[:6])
    ctx.set_geolocation({"latitude": metres(25)[0], "longitude": SITI[1], "accuracy": 90}); p.wait_for_timeout(400)      # a rough reading in the middle
    walk(ctx, p, pts[6:])
    n = gps_points(p); panel = p.get_by_test_id("gps-recording").inner_text()
    check("points accumulate while moving", n >= 10, str(n))
    check("a rough reading is skipped and counted", "skipped" in panel, panel)
    check("no stale warning stays on screen once readings are flowing", p.get_by_test_id("gps-recording").get_by_role("alert").count() == 0, p.get_by_test_id("gps-recording").inner_text())
    check("live distance is shown", re.search(r"Distance\s+\d+(\.\d+)? m", panel) is not None, panel)
    p.screenshot(path="/tmp/gps_recording.png")
    live_m = num_with_unit(re.search(r"Distance\s+([\d.]+ ?(?:m|km))", panel).group(1))
    p.get_by_role("button", name="Finish and save").click()
    check("finishing opens the line form with the recording summary", seen(p.get_by_role("heading", name="New line")) and "Recorded with GPS" in p.get_by_test_id("gps-draft-info").inner_text(), page=p)
    check("the layer defaults to one that accepts lines", p.locator("#draft-layer option:checked").inner_text() == "Roads")
    p.fill("#draft-title", "Walked road"); p.get_by_role("button", name="Save feature").click(); seen(p.get_by_test_id("track-summary"))
    t = jsn(f"select row_to_json(t)::text from (select g.point_count, g.distance_meters, g.duration_seconds, g.mode, g.user_id, f.source, f.track_id = g.id as linked, f.layer_id = '{layer_id(pid, 'Roads')}' as right_layer from gps_tracks g join features f on f.track_id = g.id where f.title='Walked road') t")
    check("DB: track saved with its feature (linked, right layer, recording user)", t and t["linked"] and t["right_layer"] and t["source"] == "gps" and t["mode"] == "line" and t["user_id"] == m.USERS["siti"]["id"], str(t))
    check("DB: every kept reading is in the track", t and t["point_count"] == n, f"{t and t['point_count']} vs {n}")
    expected = sum(hav(a, b) for a, b in zip(pts[:-1], pts[1:])) + hav(SITI, pts[0])
    check("DB distance matches the walked path (<= 1.5 %)", t and abs(t["distance_meters"] - expected) / expected < 0.015, f"{t and t['distance_meters']} vs {expected:.1f}")
    check("the live distance agreed with the saved one (<= 1.5 %)", t and abs(live_m - t["distance_meters"]) / t["distance_meters"] < 0.015, f"{live_m} vs {t and t['distance_meters']}")
    check("details describe the recording", "points" in p.get_by_test_id("track-summary").inner_text() and "walked" in p.get_by_test_id("track-summary").inner_text(), p.get_by_test_id("track-summary").inner_text())
    check("the drawn tools are back after saving", p.get_by_role("button", name="Add point").count() == 1)

    # ---- recording an area (a 30 m square), closing nearly where it started
    layer_btn(p, "Plots").click(); base = metres(60, 60); ctx.set_geolocation({"latitude": base[0], "longitude": base[1], "accuracy": 5})
    p.get_by_role("button", name="Record an area by walking its edge").click(); seen(p.get_by_test_id("gps-recording"))
    corners = [metres(60, 60), metres(60, 90), metres(30, 90), metres(30, 60), metres(59, 61)]
    ring = []; cur = corners[0]
    for c in corners[1:]: ring += leg(cur, c); cur = c
    walk(ctx, p, ring)
    p.get_by_role("button", name="Finish and save").click()
    draft_form = p.locator("form").filter(has_text="Vertices")      # (the first <form> on the page is the map search)
    check("an area recording becomes a polygon draft with an area", seen(p.get_by_role("heading", name="New polygon")) and "Area (approx.)" in draft_form.inner_text(), page=p)
    ui_area = num_with_unit(re.search(r"Area \(approx\.\)\s*([\d.,]+ ?(?:m²|ha))", draft_form.inner_text()).group(1).replace(",", ""))
    p.fill("#draft-title", "Walked plot"); p.get_by_role("button", name="Save feature").click(); seen(p.get_by_test_id("feature-area"))
    area = float(sql("select extensions.st_area(geometry::extensions.geography) from features where title='Walked plot'"))
    check("DB: polygon is about the 30 m x 30 m square walked (850-950 m2)", 850 < area < 950, str(area))
    check("preview area matched the saved area (<= 1.5 %)", abs(ui_area - area) / area < 0.015, f"{ui_area} vs {area}")
    check("DB: polygon track recorded as polygon mode", sql("select g.mode from gps_tracks g join features f on f.track_id=g.id where f.title='Walked plot'") == "polygon")

    # ---- a path that crosses itself cannot be an area; cancelling keeps nothing
    n_tracks = sql(f"select count(*) from gps_tracks where project_id='{pid}'")
    layer_btn(p, "Plots").click(); a = metres(100, 100); ctx.set_geolocation({"latitude": a[0], "longitude": a[1], "accuracy": 5})
    p.get_by_role("button", name="Record an area by walking its edge").click(); seen(p.get_by_test_id("gps-recording"))
    bow = [metres(100, 100), metres(130, 130), metres(130, 100), metres(100, 130)]
    ring = []; cur = bow[0]
    for c in bow[1:]: ring += leg(cur, c); cur = c
    walk(ctx, p, ring); p.get_by_role("button", name="Finish and save").click()
    check("a self-crossing walk is refused with advice and the recording continues", seen(p.get_by_text("crosses itself")) and p.get_by_test_id("gps-recording").is_visible(), page=p)
    p.get_by_role("button", name="Cancel", exact=True).click()
    check("cancelling a recording saves nothing and clears the panel", sql(f"select count(*) from gps_tracks where project_id='{pid}'") == n_tracks and p.get_by_role("group", name="GPS").is_visible() and p.get_by_role("button", name="Add point").count() == 1, page=p)

    # ---- the map follows you; permission taken away mid-recording ends it cleanly
    n_tracks = sql(f"select count(*) from gps_tracks where project_id='{pid}'")
    far = metres(1000, 0); ctx.set_geolocation({"latitude": far[0], "longitude": far[1], "accuracy": 5}); layer_btn(p, "Roads").click()
    p.get_by_role("button", name="Record a line by walking or driving").click(); seen(p.get_by_test_id("gps-recording"))
    route = []; cur = far
    for k in range(1, 31): nxt = metres(1000 + 25 * k, 0); route.append(nxt)
    walk(ctx, p, route, dt=500)
    p.mouse.move(100, 450); p.wait_for_timeout(300)
    lat_c, _, z = readout(p)
    check("the map followed the walk 750 m north (centre within 300 m of the position)", abs(lat_c - route[-1][0]) < 0.0027, f"centre {lat_c}, position {route[-1][0]}")
    p.screenshot(path="/tmp/gps_follow.png")
    ctx.clear_permissions()
    check("taking the permission away mid-recording stops it with a clear message", seen(p.get_by_text("Location permission is off"), 8000) and p.get_by_test_id("gps-recording").count() == 0 and p.get_by_role("group", name="GPS").is_visible(), page=p)
    check("...and nothing was saved", sql(f"select count(*) from gps_tracks where project_id='{pid}'") == n_tracks and p.get_by_role("heading", name="New line").count() == 0)

    # ---- permission denied (a context that never granted it)
    c2, q = new_page(br, "siti"); open_map(q, pid); layer_btn(q, "Points").click()
    q.get_by_role("button", name="Capture my position as a point").click()
    check("denied permission gives a plain message and leaves the panel usable", seen(q.get_by_text("Location permission is off")) and q.get_by_role("group", name="GPS").is_visible(), page=q)
    q.get_by_role("button", name="Record a line by walking or driving").click()
    check("recording is also refused politely", seen(q.get_by_text("Location permission is off")) or q.get_by_test_id("gps-recording").count() == 0, page=q)
    c2.close()
    no_errors(p, "GPS flows", allow=("Geolocation",))
    ctx.close()

def num_with_unit(text):
    mm = re.search(r"([\d.]+)\s*(m²|ha|km²|km|m)\b", text); v, u = float(mm.group(1)), mm.group(2)
    return v * {"m": 1, "km": 1000, "m²": 1, "ha": 10_000, "km²": 1_000_000}[u]
def fv(page, sel): return page.locator(sel).inner_text()

def s_photos(br):
    print("\n=== photos ===")
    d = make_images(); m.OBJECTS.clear(); m.storage_log.clear()
    pid = make_project(name="Photo Test", members={"budi": "contributor", "cici": "viewer"}); add_layers(pid, (("Points", "Point"),))
    lid = layer_id(pid, "Points")
    fb = sql(f"insert into features (layer_id, geometry, title, description, created_by) values ('{lid}', extensions.st_geomfromtext('POINT(110.8243 -7.5561)', 4326), 'Budi tree', 'teak by budi', '{m.USERS['budi']['id']}') returning id").split()[0]
    fs = sql(f"insert into features (layer_id, geometry, title, description, created_by) values ('{lid}', extensions.st_geomfromtext('POINT(110.8247 -7.5561)', 4326), 'Siti tree', 'teak by siti', '{m.USERS['siti']['id']}') returning id").split()[0]
    fj = sql(f"insert into features (layer_id, geometry, title, description, created_by) values ('{lid}', extensions.st_geomfromtext('POINT(110.8251 -7.5561)', 4326), 'Jpeg tree', 'safari style', '{m.USERS['budi']['id']}') returning id").split()[0]
    cb, b = new_page(br, "budi"); open_map(b, pid); goto_place(b)
    check("contributor opens their own feature", select_by_search(b, "budi", "Budi tree"), page=b)
    check("the gallery has exactly one control per action for assistive technology (the file inputs are hidden from it)", b.get_by_test_id("photos").get_by_role("button").count() == 2 and b.get_by_test_id("photo-input").get_attribute("aria-hidden") == "true", page=b)
    check("empty gallery says so and offers Take and Add", seen(b.get_by_text("No photos yet.")) and b.get_by_role("button", name="Take", exact=True).is_visible() and b.get_by_role("button", name="Add", exact=True).is_visible(), page=b)

    def photos(): return jsn(f"select coalesce(json_agg(row_to_json(t) order by created_at), '[]') from (select * from photos where feature_id='{fb}') t")
    def wait_count(page, n, timeout=90):
        for _ in range(timeout * 4):
            if page.locator("[data-testid=photos] ul li img").count() >= n: return True
            page.wait_for_timeout(250)
        return False
    def loaded(page, timeout=10):
        """Every thumbnail has finished loading (polls: the images arrive over signed links after the list renders)."""
        for _ in range(timeout * 5):
            if page.locator("[data-testid=photos] ul li img").evaluate_all("els => els.length > 0 && els.every(i => i.complete && i.naturalWidth > 0)"): return True
            page.wait_for_timeout(200)
        return False

    b.set_input_files("[data-testid=photo-input]", f"{d}/noise.png")
    check("an 18 MB incompressible PNG is processed and uploaded", wait_count(b, 1), page=b)
    ph = photos()
    check("DB: one row, WebP, within 2048 px and under 2 MB", len(ph) == 1 and ph[0]["mime_type"] == "image/webp" and max(ph[0]["width"], ph[0]["height"]) <= 2048 and 0 < ph[0]["file_size"] <= 2_000_000, str(ph and {k: ph[0][k] for k in ("mime_type", "width", "height", "file_size")}))
    check("DB: aspect ratio kept (3:2)", ph and abs(ph[0]["width"] / ph[0]["height"] - 1.5) < 0.01)
    check("DB: path is {project}/{feature}/{id}.webp with a _thumb twin", ph and re.fullmatch(rf"{pid}/{fb}/[0-9a-f-]{{36}}\.webp", ph[0]["storage_path"]) and ph[0]["thumbnail_path"] == ph[0]["storage_path"][:-5] + "_thumb.webp", str(ph and ph[0]["storage_path"]))
    main = m.OBJECTS.get(("photos", ph[0]["storage_path"])) if ph else None; thumb = m.OBJECTS.get(("photos", ph[0]["thumbnail_path"])) if ph else None
    check("Storage holds both files, the stored size matches the row, the thumbnail is small", main and thumb and len(main[0]) == ph[0]["file_size"] and len(thumb[0]) < len(main[0]) and Image.open(io.BytesIO(thumb[0])).size[0] <= 320, f"{main and len(main[0])} {thumb and len(thumb[0])}")
    check("DB: original file name kept, base name only", ph and ph[0]["original_filename"] == "noise.png")
    b.wait_for_timeout(500); check("the thumbnail is shown through a signed link and loads", loaded(b), page=b)

    b.set_input_files("[data-testid=photo-input]", f"{d}/rotated_gps.jpg"); wait_count(b, 2)
    ph = photos(); r = ph[-1] if len(ph) == 2 else None
    check("an EXIF-rotated photo is stored upright (800x400 -> 400x800)", r and (r["width"], r["height"]) == (400, 800), str(r and (r["width"], r["height"])))
    obj = m.OBJECTS.get(("photos", r["storage_path"])) if r else None; im = Image.open(io.BytesIO(obj[0])) if obj else None
    check("the stored image really is rotated (top red, bottom blue)", im and im.convert("RGB").getpixel((200, 100))[0] > 150 and im.convert("RGB").getpixel((200, 700))[2] > 150, str(im and (im.convert("RGB").getpixel((200, 100)), im.convert("RGB").getpixel((200, 700)))))
    check("camera GPS and other metadata are removed from the stored file", im and not im.getexif() and not im.getexif().get_ifd(0x8825) and "exif" not in im.info, str(im and dict(im.getexif())))

    b.set_input_files("[data-testid=photo-input]", f"{d}/small.jpg"); wait_count(b, 3)
    s = photos()[-1] if len(photos()) == 3 else None
    check("a small photo is never enlarged", s and (s["width"], s["height"]) == (640, 480), str(s and (s["width"], s["height"])))

    before = len(photos())
    b.set_input_files("[data-testid=photo-input]", f"{d}/photo.heic")
    check("HEIC is refused with an explanation", seen(b.get_by_text("HEIC photos can't be read")), page=b)
    b.set_input_files("[data-testid=photo-input]", f"{d}/corrupt.jpg")
    check("a file that is not an image is refused", seen(b.get_by_text("couldn't be read as a photo")), page=b)
    b.set_input_files("[data-testid=photo-input]", f"{d}/notes.pdf")
    check("a PDF is refused", seen(b.get_by_text("Use a JPEG, PNG or WebP photo")), page=b)
    check("refused files leave nothing in the database or Storage", len(photos()) == before and len([k for k in m.OBJECTS]) == 2 * before)
    for _ in range(3): b.get_by_role("button", name="Dismiss").first.click()
    check("messages can be dismissed", b.get_by_role("button", name="Dismiss").count() == 0)

    b.set_input_files("[data-testid=photo-input]", [f"{d}/small.jpg", f"{d}/rotated_gps.jpg"]); wait_count(b, 5)
    check("several photos can be added at once", len(photos()) == 5 and loaded(b), str(len(photos())))
    check("every photo got exactly two files in Storage", len(m.OBJECTS) == 10)
    b.screenshot(path="/tmp/photos_gallery.png")

    # lightbox, delete
    b.locator("[data-testid=photos] ul li button").first.click()
    dlg = b.get_by_role("dialog", name="Photo")
    check("opening a photo shows the full image", seen(dlg.locator("img")) and (b.wait_for_timeout(500) or True) and dlg.locator("img").evaluate("i => i.complete && i.naturalWidth > 0"), page=b)
    b.keyboard.press("Escape"); check("Escape closes the viewer", dlg.count() == 0)
    b.locator("[data-testid=photos] ul li button").first.click(); dlg.get_by_role("button", name="Delete…").click()
    check("deleting asks for confirmation", seen(dlg.get_by_text("Delete this photo permanently?")) and len(photos()) == 5)
    dlg.get_by_role("button", name="Keep").click(); check("Keep cancels", len(photos()) == 5)
    first = photos()[0]; dlg.get_by_role("button", name="Delete…").click(); dlg.get_by_role("button", name="Delete photo").click()
    check("the uploader deletes their own photo", seen(b.get_by_text("Photos (4)"), 6000) and len(photos()) == 4, page=b)
    check("both files are removed from Storage", ("photos", first["storage_path"]) not in m.OBJECTS and ("photos", first["thumbnail_path"]) not in m.OBJECTS and len(m.OBJECTS) == 8)

    # another user's photo: the owner adds one to budi's feature
    co, o = new_page(br, "siti"); open_map(o, pid); goto_place(o); select_by_search(o, "budi", "Budi tree")
    o.set_input_files("[data-testid=photo-input]", f"{d}/small.jpg"); wait_count(o, 5)
    check("the owner can add a photo to a contributor's feature", len(photos()) == 5, str(len(photos())))
    b.reload(); open_map(b, pid); goto_place(b); select_by_search(b, "budi", "Budi tree"); wait_count(b, 5); b.wait_for_timeout(500)
    imgs = b.locator("[data-testid=photos] ul li button")
    deletable = []
    for i in range(imgs.count()):
        imgs.nth(i).click(); seen(b.get_by_role("dialog")); deletable.append(b.get_by_role("dialog").get_by_role("button", name="Delete…").count() == 1); b.keyboard.press("Escape")
    check("a contributor can delete their own photos but not the owner's", deletable.count(True) == 4 and deletable.count(False) == 1, str(deletable))
    check("contributor has no Add or Take on a feature they did not create", (select_by_search(b, "siti", "Siti tree") and True) and b.get_by_role("button", name="Take", exact=True).count() == 0 and b.get_by_role("button", name="Add", exact=True).count() == 0, page=b)

    cv, v = new_page(br, "cici"); open_map(v, pid); goto_place(v); select_by_search(v, "budi", "Budi tree"); wait_count(v, 5); v.wait_for_timeout(500)
    check("viewer sees the photos", v.locator("[data-testid=photos] ul li img").count() == 5 and loaded(v), page=v)
    check("viewer has no Add, Take or Delete", v.get_by_role("button", name="Take", exact=True).count() == 0 and v.get_by_role("button", name="Add", exact=True).count() == 0 and (v.locator("[data-testid=photos] ul li button").first.click() or True) and seen(v.get_by_role("dialog")) and v.get_by_role("dialog").get_by_role("button", name="Delete…").count() == 0, page=v)
    v.keyboard.press("Escape")

    # a browser that cannot encode WebP (Safari before 17): JPEG, with the matching file extensions
    cj, j = new_page(br, "budi", init_script=NO_WEBP_ENCODER); open_map(j, pid); goto_place(j); select_by_search(j, "safari", "Jpeg tree")
    check("(the init script really makes WebP unavailable)", j.evaluate("""async () => { const c = new OffscreenCanvas(4, 4); c.getContext('2d').fillRect(0, 0, 4, 4); return (await c.convertToBlob({ type: 'image/webp' })).type }""") == "image/png")
    j.set_input_files("[data-testid=photo-input]", [f"{d}/small.jpg", f"{d}/rotated_gps.jpg"]); wait_count(j, 2)
    jp = jsn(f"select coalesce(json_agg(row_to_json(t) order by created_at), '[]') from (select * from photos where feature_id='{fj}') t")
    check("without WebP the photos are stored as JPEG, with .jpg paths the database accepts", len(jp) == 2 and all(r["mime_type"] == "image/jpeg" and r["storage_path"].endswith(".jpg") and r["thumbnail_path"].endswith("_thumb.jpg") for r in jp), str([(r["mime_type"], r["storage_path"][-8:]) for r in jp]))
    objs = [m.OBJECTS.get(("photos", r["storage_path"])) for r in jp]
    check("the stored files really are JPEG, rotated, and free of metadata", all(o and o[1] == "image/jpeg" and Image.open(io.BytesIO(o[0])).format == "JPEG" for o in objs) and (400, 800) in [Image.open(io.BytesIO(o[0])).size for o in objs] and all(not Image.open(io.BytesIO(o[0])).getexif() for o in objs), str([o and (o[1], Image.open(io.BytesIO(o[0])).format) for o in objs]))
    check("JPEG thumbnails load too", loaded(j), page=j)
    cj.close()

    # the 20-photo limit
    sql(f"insert into photos (id, feature_id, storage_path, thumbnail_path, mime_type, width, height, file_size) "
        f"select g, '{fb}', '{pid}/{fb}/' || g || '.webp', '{pid}/{fb}/' || g || '_thumb.webp', 'image/webp', 10, 10, 100 from (select gen_random_uuid() g from generate_series(1, 15)) s")
    o.reload(); open_map(o, pid); goto_place(o); select_by_search(o, "budi", "Budi tree"); o.wait_for_timeout(800)
    check("the gallery counts all 20", seen(o.get_by_text("Photos (20)")), page=o)
    o.set_input_files("[data-testid=photo-input]", f"{d}/small.jpg")
    check("the 21st photo is refused before anything is uploaded", seen(o.get_by_text("at most 20 photos")) and len(photos()) == 20, page=o)

    # cleanup of files when a feature or layer disappears
    n_before = len(m.OBJECTS); m.storage_log.clear()
    o.get_by_role("button", name="Delete…").click(); o.get_by_role("button", name="Delete feature").click()
    check("deleting a feature removes its photo files from Storage", seen(o.get_by_text("Feature deleted")) and not [k for k in m.OBJECTS if f"/{fb}/" in k[1]] and any(a[0] == "remove" for a in m.storage_log), f"{n_before} -> {len(m.OBJECTS)}")
    check("...and the rows (while another feature's photos are untouched)", sql(f"select count(*) from photos where feature_id='{fb}'") == "0" and sql(f"select count(*) from photos where feature_id='{fj}'") == "2")
    TILE_ABORT = ("AJAXError: Failed to fetch (0): http://127.0.0.1:54500",)      # a page.reload() cancels the map's in-flight tile requests
    no_errors(b, "photos (contributor)", allow=TILE_ABORT); no_errors(o, "photos (owner)", allow=TILE_ABORT)
    cb.close(); co.close(); cv.close()

def s_phone(br):
    print("\n=== phone layout ===")
    pid = make_project(name="Phone Test", members={"budi": "contributor"}); add_layers(pid)
    add_field(pid, "species", "Species", "text")
    ctx, p = new_page(br, "siti", geo={"latitude": SITI[0], "longitude": SITI[1], "accuracy": 5}, viewport=(390, 844), device_scale_factor=2, is_mobile=True, has_touch=True)
    open_map(p, pid)
    box = p.get_by_role("group", name="GPS").bounding_box()
    check("GPS buttons fit inside a 390 px wide phone and are touch-sized", box and box["x"] >= 0 and box["x"] + box["width"] <= 390 and all(b.bounding_box()["height"] >= 44 for b in p.get_by_role("group", name="GPS").get_by_role("button").all()), str(box))
    check("no horizontal scrolling on the map screen", p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
    if p.get_by_role("button", name="Close layers").count() == 0: p.get_by_role("button", name="Layers", exact=True).click()   # the sheet may already be open
    layer_btn(p, "Points").click(); p.get_by_role("button", name="Close layers").click()
    p.get_by_role("button", name="Capture my position as a point").tap()
    check("a GPS capture opens the details sheet on a phone", seen(p.get_by_role("heading", name="New point")), page=p)
    check("the form is usable: GPS details, survey field and Save are reachable", p.get_by_test_id("gps-draft-info").is_visible() and p.locator("#draft-f-species").is_visible())
    p.screenshot(path="/tmp/phone_draft.png")
    p.fill("#draft-title", "Phone tree"); p.get_by_role("button", name="Save feature").tap(); seen(p.get_by_test_id("gps-info"))
    check("saved from a phone", sql(f"select source from features where title='Phone tree'") == "gps", page=p)
    check("photo controls fit the sheet", p.get_by_role("button", name="Take", exact=True).is_visible() and p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), page=p)
    p.goto(f"{BASE}/projects/{pid}/fields"); seen(p.get_by_role("heading", name="Survey fields").first)
    check("the fields page has no horizontal overflow on a phone", p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), page=p)
    check("its inputs are touch-sized", all(el["h"] >= 36 for el in p.locator("#nf-name, #nf-type, #nf-layer").evaluate_all("els => els.map(e => ({h: e.getBoundingClientRect().height}))")))
    p.screenshot(path="/tmp/phone_fields.png")
    no_errors(p, "phone", allow=("Geolocation",))
    ctx.close()

# --------------------------------------------------------------------------------------------------------- main
st = Stack(); st.start()
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(**LAUNCH)
        for name in SECTIONS:
            globals()["s_" + name](br)
        br.close()
finally:
    st.stop()
ok = sum(1 for _, c in results if c)
print(f"\n{ok}/{len(results)} checks passed")
sys.exit(0 if ok == len(results) else 1)
