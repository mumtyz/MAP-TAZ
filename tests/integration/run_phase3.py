import sys; sys.path.insert(0, "/tmp/e2e")
from p3_common import *
from playwright.sync_api import sync_playwright

def num_with_unit(text):
    mm = re.search(r"([\d.]+)\s*(m²|ha|km²|km|m)\b", text)
    v, u = float(mm.group(1)), mm.group(2)
    return v * {"m": 1, "km": 1000, "m²": 1, "ha": 10_000, "km²": 1_000_000}[u]
def close(a, b, rel=0.01): return abs(a - b) <= rel * max(abs(b), 1e-9)
def layer_btn(page, name): return page.get_by_role("button", name=re.compile(rf"^{name}\b")).first
def tool(page, name): page.get_by_role("button", name=name).click()
def wait_zoom(page, z=15.5):
    for _ in range(60):
        if readout(page)[2] >= z: return True
        page.wait_for_timeout(200)
    return False
def draw(page, tool_name, pts, finish=True):
    tool(page, tool_name)
    for x, y in pts: page.mouse.click(x, y); page.wait_for_timeout(120)
    if finish: tool(page, "Finish"); page.wait_for_timeout(300)
def attribution_visible(page):
    return page.evaluate("""()=>{const a=document.querySelector('.maplibregl-ctrl-attrib'); if(!a) return false;
      const r=a.getBoundingClientRect(); if(r.width===0||r.height===0) return false;
      const e=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!e && a.contains(e)}""")
def fv(page, sel): return page.locator(sel).inner_text()

st = Stack(); st.start()
try:
  with sync_playwright() as pw:
    br = pw.chromium.launch(**launch_opts(GL_ARGS))
    desk = {k: br.new_context(viewport={"width": 1280, "height": 900}) for k in ("siti", "budi", "cici", "dewi")}
    P = {k: c.new_page() for k, c in desk.items()}
    errs = {k: [] for k in P}
    for k, p in P.items():
        p.on("console", lambda msg, k=k: errs[k].append(msg.text[:200]) if msg.type == "error" else None)
        p.on("pageerror", lambda e, k=k: errs[k].append("PAGEERROR " + str(e)[:200]))
    siti = P["siti"]
    pid = make_project(members={"budi": "contributor", "cici": "viewer"})

    # =============== owner: layers ===============
    login(siti, "siti"); open_map(siti, pid)
    check("map renders (canvas + controls + attribution)", siti.locator("canvas.maplibregl-canvas").is_visible() and siti.locator(".maplibregl-ctrl-zoom-in").is_visible() and siti.locator(".maplibregl-ctrl-scale").is_visible())
    check("empty project invites a first layer", seen(siti.get_by_text("No layers yet")))
    def new_layer(name, label):
        siti.get_by_role("button", name="New layer").click(); siti.fill("#layer-name", name); siti.select_option("#layer-type", label)
        siti.get_by_role("button", name="Create layer").click(); siti.wait_for_selector(f"text={name}")
    new_layer("Points", "Point"); new_layer("Roads", "LineString"); new_layer("Plots", "Polygon"); new_layer("Anything", "Mixed")
    check("four layers created with the right geometry types", sql(f"select string_agg(name||':'||geometry_type, ',' order by name) from layers where project_id='{pid}'") == "Anything:Mixed,Plots:Polygon,Points:Point,Roads:LineString")
    siti.get_by_role("button", name="New layer").click(); siti.fill("#layer-name", " roads "); siti.get_by_role("button", name="Create layer").click()
    check("duplicate layer name is refused with a clear message", seen(siti.get_by_text("already exists")) and sql(f"select count(*) from layers where project_id='{pid}'") == "4", page=siti)
    siti.get_by_role("button", name="New layer").click()

    # =============== owner: coordinate search, then draw a point ===============
    siti.fill("#map-search", "-7.5561, 110.8243"); siti.keyboard.press("Enter")
    check("coordinate search flies to the location (zoom >= 16)", wait_zoom(siti, 15.9))
    lat0, lng0, _ = readout(siti)
    check("map centred on the searched coordinates", abs(lat0 + 7.5561) < 2e-4 and abs(lng0 - 110.8243) < 2e-4, f"{lat0},{lng0}")
    layer_btn(siti, "Points").click()
    P1 = (560, 420); lat1, lng1 = at(siti, *P1)
    tool(siti, "Add point"); siti.mouse.click(*P1)
    check("point click opens the new-feature form", seen(siti.get_by_role("heading", name="New point")), page=siti)
    check("draft shows the clicked position", f"{lat1:.6f}" in siti.locator("form").filter(has_text="Position").inner_text())
    siti.fill("#draft-title", "Tree 1"); siti.fill("#draft-category", "tree"); siti.fill("#draft-description", "Teak tree"); siti.get_by_role("button", name="Save feature").click()
    check("saved point is selected with its details", seen(siti.get_by_test_id("feature-title")) and fv(siti, "[data-testid=feature-title]") == "Tree 1", page=siti)
    row = sql(f"select extensions.st_x(geometry)||'|'||extensions.st_y(geometry)||'|'||geometry_type||'|'||created_by from features where project_id='{pid}' and title='Tree 1'").split("|")
    check("DB: point stored in WGS 84 where the user clicked (<= 0.2 m)", abs(float(row[0]) - lng1) < 2e-6 and abs(float(row[1]) - lat1) < 2e-6, f"{row} vs {lat1},{lng1}")
    check("DB: geometry type and creator", row[2] == "Point" and row[3] == m.USERS["siti"]["id"])
    check("details panel shows the stored position", f"{float(row[1]):.6f}, {float(row[0]):.6f}" == fv(siti, "[data-testid=feature-position]"), fv(siti, "[data-testid=feature-position]"))

    # =============== owner: line, polygon, invalid polygon, undo, wrong layer ===============
    layer_btn(siti, "Roads").click()
    draw(siti, "Draw line", [(620, 300), (720, 330), (800, 300)])
    check("line finishes via the Finish button and opens the form", seen(siti.get_by_role("heading", name="New line")), page=siti)
    siti.fill("#draft-title", "Main road"); siti.get_by_role("button", name="Save feature").click(); seen(siti.get_by_test_id("feature-length"))
    r = sql(f"select extensions.st_numpoints(geometry)||'|'||extensions.st_length(geometry::extensions.geography) from features where title='Main road'").split("|")
    check("DB: line has the 3 clicked vertices", r[0] == "3", str(r))
    check("UI length matches the database's geodesic length (<= 1 %)", close(num_with_unit(fv(siti, "[data-testid=feature-length]")), float(r[1])), f"{fv(siti, '[data-testid=feature-length]')} vs {r[1]}")

    layer_btn(siti, "Plots").click()
    PG = [(520, 560), (700, 560), (700, 680), (520, 680)]
    draw(siti, "Draw polygon", PG)
    check("polygon finishes and opens the form", seen(siti.get_by_role("heading", name="New polygon")), page=siti)
    siti.fill("#draft-title", "Plot A"); siti.get_by_role("button", name="Save feature").click(); seen(siti.get_by_test_id("feature-area"))
    r = sql("select extensions.st_isvalid(geometry)||'|'||extensions.st_area(geometry::extensions.geography)||'|'||extensions.st_npoints(geometry) from features where title='Plot A'").split("|")
    check("DB: polygon is valid and closed (4 corners + closing point)", r[0] == "true" and r[2] == "5", str(r))
    check("UI area matches the database's geodesic area (<= 1 %)", close(num_with_unit(fv(siti, "[data-testid=feature-area]")), float(r[1])), f"{fv(siti, '[data-testid=feature-area]')} vs {r[1]}")

    before = sql(f"select count(*) from features where project_id='{pid}'")
    layer_btn(siti, "Anything").click()
    draw(siti, "Draw polygon", [(880, 300), (940, 380), (940, 300), (880, 380)])   # a bow-tie: its edges cross
    siti.wait_for_timeout(700)
    check("self-intersecting polygon is refused: no form, nothing saved", siti.get_by_role("heading", name="New polygon").count() == 0 and sql(f"select count(*) from features where project_id='{pid}'") == before)
    tool(siti, "Cancel drawing")
    check("cancelling returns to browse mode", siti.get_by_role("button", name="Browse and select").get_attribute("aria-pressed") == "true")

    layer_btn(siti, "Roads").click()
    tool(siti, "Draw line")
    for x, y in [(560, 740), (640, 760), (720, 740)]: siti.mouse.click(x, y); siti.wait_for_timeout(120)
    tool(siti, "Undo last point"); siti.wait_for_timeout(200); tool(siti, "Finish")
    seen(siti.get_by_role("heading", name="New line")); siti.fill("#draft-title", "Undo test"); siti.get_by_role("button", name="Save feature").click(); seen(siti.get_by_test_id("feature-length"))
    check("undo removed the last vertex (2 vertices saved)", sql("select extensions.st_numpoints(geometry) from features where title='Undo test'") == "2")

    layer_btn(siti, "Points").click(); tool(siti, "Draw polygon")
    check("a polygon tool on a Points layer is refused with an explanation", seen(siti.get_by_text("only holds points")), page=siti)

    # =============== owner: select, edit details, edit shape, delete ===============
    siti.mouse.click(900, 200); siti.wait_for_timeout(200)           # empty map area -> deselect
    tool(siti, "Browse and select"); siti.mouse.click(*P1)
    check("clicking a saved point selects it", seen(siti.get_by_test_id("feature-title")) and fv(siti, "[data-testid=feature-title]") == "Tree 1", page=siti)
    siti.get_by_role("button", name="Edit details").click(); siti.fill("#edit-title", "Tree 1 (teak)"); siti.get_by_role("button", name="Save", exact=True).click()
    check("attribute edit saved", seen(siti.get_by_text("Tree 1 (teak)")) and sql("select count(*) from features where title='Tree 1 (teak)'") == "1")

    target = (P1[0] + 90, P1[1] + 60); lat2, lng2 = at(siti, *target); at(siti, *P1)
    siti.get_by_role("button", name="Edit shape").click(); siti.wait_for_timeout(400)
    siti.mouse.move(*P1); siti.mouse.down(); siti.mouse.move(P1[0] + 40, P1[1] + 25, steps=6); siti.mouse.move(*target, steps=6); siti.mouse.up(); siti.wait_for_timeout(300)
    siti.get_by_role("button", name="Save shape").click(); seen(siti.get_by_text("Shape saved."))
    row = sql("select extensions.st_x(geometry)||'|'||extensions.st_y(geometry) from features where title='Tree 1 (teak)'").split("|")
    check("dragging a point and saving stores the new position (<= 0.2 m of the drop)", abs(float(row[0]) - lng2) < 3e-6 and abs(float(row[1]) - lat2) < 3e-6, f"{row} vs {lat2},{lng2}")
    P1 = target; TREE_AT_SEARCH = target

    area0 = float(sql("select extensions.st_area(geometry::extensions.geography) from features where title='Plot A'"))
    siti.mouse.click(610, 620)                                       # inside the polygon
    check("clicking inside a polygon selects it", seen(siti.get_by_test_id("feature-area")) and fv(siti, "[data-testid=feature-title]") == "Plot A", page=siti)
    corner_lat, corner_lng = at(siti, 520 - 50, 560 - 40); at(siti, 520, 560)
    siti.get_by_role("button", name="Edit shape").click(); siti.wait_for_timeout(500)
    siti.mouse.move(520, 560); siti.mouse.down(); siti.mouse.move(500, 540, steps=5); siti.mouse.move(470, 520, steps=5); siti.mouse.up(); siti.wait_for_timeout(300)
    siti.get_by_role("button", name="Save shape").click(); seen(siti.get_by_text("Shape saved."))
    area1 = float(sql("select extensions.st_area(geometry::extensions.geography) from features where title='Plot A'"))
    first = sql("select extensions.st_x(extensions.st_pointn(extensions.st_exteriorring(geometry),1))||'|'||extensions.st_y(extensions.st_pointn(extensions.st_exteriorring(geometry),1)) from features where title='Plot A'").split("|")
    check("dragging a polygon corner changes its area and keeps it valid", area1 > area0 * 1.05 and sql("select extensions.st_isvalid(geometry) from features where title='Plot A'") == "t", f"{area0} -> {area1}")
    check("the dragged corner landed where it was dropped (<= 0.3 m)", abs(float(first[0]) - corner_lng) < 4e-6 and abs(float(first[1]) - corner_lat) < 4e-6, f"{first} vs {corner_lat},{corner_lng}")

    def reselect_polygon():
        siti.mouse.click(900, 250); siti.wait_for_timeout(400)
        for _ in range(4):                   # a just-saved shape can take a moment to be hit-testable (software rendering)
            siti.mouse.click(640, 590)
            if seen(siti.get_by_test_id("feature-area"), 2500): return True
            siti.wait_for_timeout(600)
        return False
    reselect_polygon()
    check("polygon is selectable again after its first reshaping", seen(siti.get_by_test_id("feature-title")) and fv(siti, "[data-testid=feature-title]") == "Plot A", page=siti)
    siti.get_by_role("button", name="Edit shape").click(); siti.wait_for_timeout(500)
    siti.mouse.move(700, 620); siti.mouse.down(); siti.mouse.move(720, 620, steps=4); siti.mouse.move(745, 620, steps=4); siti.mouse.up(); siti.wait_for_timeout(300)
    siti.get_by_role("button", name="Save shape").click(); seen(siti.get_by_text("Shape saved."))
    check("dragging an edge's midpoint adds a vertex (5 -> 6 positions, still valid)", sql("select extensions.st_npoints(geometry)||'|'||extensions.st_isvalid(geometry) from features where title='Plot A'") == "6|true", sql("select extensions.st_npoints(geometry) from features where title='Plot A'"))
    reselect_polygon(); siti.get_by_role("button", name="Edit shape").click(); siti.wait_for_timeout(500)
    siti.mouse.click(520, 680, button="right"); siti.wait_for_timeout(300)
    siti.get_by_role("button", name="Save shape").click(); seen(siti.get_by_text("Shape saved."))
    check("right-clicking a vertex removes it (6 -> 5 positions, still valid)", sql("select extensions.st_npoints(geometry)||'|'||extensions.st_isvalid(geometry) from features where title='Plot A'") == "5|true", sql("select extensions.st_npoints(geometry) from features where title='Plot A'"))
    reselect_polygon(); siti.get_by_role("button", name="Edit shape").click(); siti.wait_for_timeout(400)
    siti.keyboard.press("Delete"); siti.wait_for_timeout(300)
    check("the Delete key does not remove the shape while reshaping", siti.get_by_role("button", name="Save shape").is_visible() and sql("select count(*) from features where title='Plot A'") == "1")
    siti.get_by_role("button", name="Cancel", exact=True).click(); siti.wait_for_timeout(300)

    siti.mouse.click(900, 200)
    siti.mouse.click(640, 750)                                       # on the 'Undo test' line (between its two vertices)
    if seen(siti.get_by_test_id("feature-title"), 3000) and fv(siti, "[data-testid=feature-title]") == "Undo test":
        siti.get_by_role("button", name="Delete…").click(); siti.get_by_role("button", name="Delete feature").click(); seen(siti.get_by_text("Feature deleted."))
    check("deleting a feature removes it from the database", sql("select count(*) from features where title='Undo test'") == "0", page=siti)

    # =============== persistence, zoom, visibility, search ===============
    siti.reload(); siti.wait_for_selector("[data-testid=coords]"); siti.wait_for_timeout(1500)
    siti.fill("#map-search", "teak"); siti.get_by_role("button", name=re.compile("Tree 1")).click(); wait_zoom(siti, 16.9)
    siti.mouse.click(900, 250); siti.wait_for_timeout(300)               # deselect on empty map
    P1 = (640, 450); siti.mouse.click(*P1)
    check("after a reload the saved feature is drawn and selectable", seen(siti.get_by_test_id("feature-title")) and "Tree 1" in fv(siti, "[data-testid=feature-title]"), page=siti)
    layer_row = siti.get_by_role("button", name="Zoom to layer Roads")
    ext = sql(f"select extensions.st_xmin(extensions.st_extent(geometry))||'|'||extensions.st_ymin(extensions.st_extent(geometry))||'|'||extensions.st_xmax(extensions.st_extent(geometry))||'|'||extensions.st_ymax(extensions.st_extent(geometry)) from features where title='Main road'").split("|")
    siti.get_by_role("button", name="Zoom to layer Points").click(); siti.wait_for_timeout(1200)
    latc, lngc, zc = readout(siti)
    check("zoom to layer centres on the layer's features", abs(lngc - lng2) < 3e-4 and abs(latc - lat2) < 3e-4 and zc >= 15, f"{latc},{lngc},{zc}")
    P1 = (640, 450); siti.mouse.click(900, 250); siti.get_by_role("button", name="Hide layer Points").click(); siti.wait_for_timeout(900)
    siti.mouse.click(*P1)
    check("a hidden layer's features can't be selected", siti.get_by_test_id("feature-title").count() == 0 or "Tree" not in fv(siti, "[data-testid=feature-title]"))
    siti.get_by_role("button", name="Show layer Points").click(); siti.wait_for_timeout(900)
    for _ in range(4):                       # software rendering can lag a frame behind the filter change
        siti.mouse.click(*P1)
        if seen(siti.get_by_test_id("feature-title"), 2500): break
        siti.wait_for_timeout(500)
    check("showing it again restores selection", seen(siti.get_by_test_id("feature-title")) and "Tree 1" in fv(siti, "[data-testid=feature-title]"), page=siti)
    siti.fill("#map-search", "main road"); seen(siti.get_by_role("button", name=re.compile("Main road")))
    siti.get_by_role("button", name=re.compile("Main road")).click()
    check("feature search finds a feature and selects it", seen(siti.get_by_test_id("feature-title")) and fv(siti, "[data-testid=feature-title]") == "Main road", page=siti)
    siti.screenshot(path="/tmp/shots/p3-desktop.png")

    # =============== basemap switching keeps data and drawing working ===============
    siti.select_option("#basemap", "tiles-test"); siti.wait_for_timeout(2500)
    check("raster basemap requests tiles from the configured URL", len(tile_hits) > 0, str(len(tile_hits)))
    check("basemap attribution is shown", seen(siti.get_by_text("© Test tiles")))
    siti.mouse.click(900, 250); siti.wait_for_timeout(200); siti.mouse.click(640, 450); seen(siti.get_by_test_id("feature-title"))
    check("attribution stays visible, not covered, while the details panel is open (desktop)", attribution_visible(siti), page=siti)
    siti.mouse.click(900, 250); siti.wait_for_timeout(300); siti.mouse.click(640, 450)      # the map is centred on "Main road" after the search
    check("features still selectable after switching basemap", seen(siti.get_by_test_id("feature-title")) and fv(siti, "[data-testid=feature-title]") == "Main road", page=siti)
    layer_btn(siti, "Points").click(); tool(siti, "Add point"); siti.mouse.click(420, 300)
    check("drawing still works after switching basemap", seen(siti.get_by_role("heading", name="New point")), page=siti)
    check("basemap is locked while a draft is open", siti.locator("#basemap").is_disabled())
    siti.get_by_role("button", name="Discard").click(); siti.wait_for_timeout(300)
    siti.select_option("#basemap", "blank"); siti.wait_for_timeout(800)

    # =============== roles in the UI and through the API ===============
    budi = P["budi"]; login(budi, "budi"); open_map(budi, pid); budi.wait_for_selector("text=Roads")
    check("contributor cannot create layers", budi.get_by_role("button", name="New layer").count() == 0)
    check("contributor has the drawing tools", budi.get_by_role("button", name="Add point").is_visible())
    wait_zoom(budi, 1); budi.fill("#map-search", "-7.5561, 110.8243"); budi.keyboard.press("Enter"); wait_zoom(budi, 15.9)
    layer_btn(budi, "Points").click(); tool(budi, "Add point"); budi.mouse.click(380, 330)
    seen(budi.get_by_role("heading", name="New point")); budi.fill("#draft-title", "Budi pin"); budi.get_by_role("button", name="Save feature").click()
    check("contributor can add a feature", seen(budi.get_by_test_id("feature-title")) and sql(f"select created_by from features where title='Budi pin'") == m.USERS["budi"]["id"], page=budi)
    check("contributor can edit and reshape their own feature but not delete it", budi.get_by_role("button", name="Edit details").is_visible() and budi.get_by_role("button", name="Edit shape").is_visible() and budi.get_by_role("button", name="Delete…").count() == 0)
    budi.mouse.click(900, 250); tool(budi, "Browse and select")
    budi.fill("#map-search", "teak"); budi.get_by_role("button", name=re.compile("Tree 1")).click()
    seen(budi.get_by_test_id("feature-title")); budi.wait_for_timeout(500)
    check("contributor sees others' features read-only", "Tree" in fv(budi, "[data-testid=feature-title]") and budi.get_by_role("button", name="Edit details").count() == 0 and budi.get_by_role("button", name="Edit shape").count() == 0 and budi.get_by_role("button", name="Delete…").count() == 0, page=budi)
    pts_f = sql("select id from features where title='Tree 1 (teak)'")
    st_, _ = api("budi", f"features?id=eq.{pts_f}", "PATCH", {"title": "hijacked"})
    check("API: contributor PATCH on someone else's feature has no effect", sql("select title from features where id='%s'" % pts_f) == "Tree 1 (teak)")
    api("budi", f"features?title=eq.Budi%20pin", "DELETE")
    check("API: contributor cannot delete even their own feature", sql("select count(*) from features where title='Budi pin'") == "1")
    lay = {n: i for n, i in (r.split("|") for r in sql(f"select name||'|'||id from layers where project_id='{pid}'").splitlines())}
    st_, body = api("budi", "features", "POST", {"layer_id": lay["Plots"], "geometry": json.dumps({"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]]})})
    check("API: self-intersecting polygon is rejected by the database", body and body.get("message") == "invalid_geometry", f"{st_} {body}")
    st_, body = api("budi", "features", "POST", {"layer_id": lay["Points"], "geometry": json.dumps({"type": "LineString", "coordinates": [[1, 1], [2, 2]]})})
    check("API: shape that doesn't match the layer type is rejected", body and body.get("message") == "geometry_type_mismatch", f"{st_} {body}")
    st_, body = api("budi", "features", "POST", {"layer_id": lay["Points"], "geometry": json.dumps({"type": "Point", "coordinates": [1, 1]}), "created_by": m.USERS["siti"]["id"]})
    check("API: forging created_by is refused", st_ in (401, 403), f"{st_} {body}")
    st_, body = api("budi", "layers", "POST", {"project_id": pid, "name": "Sneaky"})
    check("API: contributor cannot create layers", st_ in (401, 403) and sql("select count(*) from layers where name='Sneaky'") == "0", f"{st_}")
    st_, body = api("budi", "features", "POST", {"layer_id": lay["Points"], "geometry": json.dumps({"type": "Point", "coordinates": [200, 5]})})
    check("API: out-of-range coordinates are rejected", body and body.get("message") == "invalid_coordinates", f"{st_} {body}")

    cici = P["cici"]; login(cici, "cici"); open_map(cici, pid); cici.wait_for_selector("text=Roads")
    check("viewer sees no drawing tools or layer controls", cici.get_by_role("button", name="Add point").count() == 0 and cici.get_by_role("button", name="New layer").count() == 0 and cici.get_by_role("button", name=re.compile("^Edit layer")).count() == 0)
    cici.fill("#map-search", "teak"); cici.get_by_role("button", name=re.compile("Tree 1")).click()
    check("viewer can select and read a feature, with no edit actions", seen(cici.get_by_test_id("feature-title")) and cici.get_by_role("button", name="Edit details").count() == 0 and cici.get_by_role("button", name="Delete…").count() == 0, page=cici)
    st_, body = api("cici", "features", "POST", {"layer_id": lay["Points"], "geometry": json.dumps({"type": "Point", "coordinates": [1, 1]})})
    check("API: viewer cannot insert features", st_ in (401, 403), f"{st_} {body}")

    dewi = P["dewi"]; login(dewi, "dewi"); dewi.goto(f"{BASE}/projects/{pid}/map"); dewi.wait_for_load_state("networkidle")
    check("stranger gets a 404 page for the map", seen(dewi.get_by_text("We can’t find that project")) and dewi.locator("canvas").count() == 0, page=dewi)
    st_, body = api("dewi", "rpc/features_in_bbox", "POST", {"p_project_id": pid, "p_west": -180, "p_south": -90, "p_east": 180, "p_north": 90})
    check("API: stranger's bbox query returns an empty collection", st_ == 200 and body["features"] == [], f"{st_} {body}")
    st_, body = api("dewi", "rpc/get_feature", "POST", {"p_feature_id": pts_f})
    check("API: stranger cannot read a feature by id", st_ == 200 and body is None, f"{st_} {body}")
    st_, body = api("dewi", "features", "POST", {"layer_id": lay["Points"], "geometry": json.dumps({"type": "Point", "coordinates": [1, 1]})})
    check("API: stranger gets layer_not_found (no existence leak)", body and body.get("message") == "layer_not_found", f"{st_} {body}")

    # =============== activity feed ===============
    siti.goto(f"{BASE}/projects/{pid}"); siti.wait_for_load_state("networkidle")
    check("project activity records layers and features", seen(siti.get_by_text("created the layer “Points”")) and siti.get_by_text("added a point to “Points”").count() >= 1, page=siti)

    # =============== owner: rename + delete a layer (cascade) ===============
    open_map(siti, pid); siti.wait_for_selector("text=Plots")
    siti.get_by_role("button", name="Edit layer Plots").click(); siti.fill("#rename-" + lay["Plots"], "Parcels"); siti.get_by_role("button", name="Rename").click()
    check("layer rename works", seen(siti.get_by_role("button", name=re.compile("^Parcels"))) and sql(f"select name from layers where id='{lay['Plots']}'") == "Parcels")
    siti.get_by_role("button", name="Edit layer Parcels").click()
    siti.get_by_role("button", name="Delete layer…").click(); siti.get_by_role("button", name="Delete layer", exact=True).click(); seen(siti.get_by_text("Layer deleted."))
    check("deleting a layer cascades to its features", sql(f"select count(*) from layers where id='{lay['Plots']}'") == "0" and sql("select count(*) from features where title='Plot A'") == "0")

    # =============== current location control (simulated device position) ===============
    geo = br.new_context(viewport={"width": 1280, "height": 900}, geolocation={"latitude": -7.7956, "longitude": 110.3695}, permissions=["geolocation"])
    gp = geo.new_page(); login(gp, "siti"); open_map(gp, pid)
    gp.locator(".maplibregl-ctrl-geolocate").click()
    ok = False
    for _ in range(50):
        glat, glng, gz = readout(gp)
        if abs(glat + 7.7956) < 0.01 and abs(glng - 110.3695) < 0.01: ok = True; break
        gp.wait_for_timeout(200)
    check("current-location control flies to the device position", ok, f"{readout(gp)}")

    # =============== mobile: touch drawing ===============
    mob = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mp = mob.new_page(); merr = []; mp.on("console", lambda msg: merr.append(msg.text[:200]) if msg.type == "error" else None)
    login(mp, "siti"); open_map(mp, pid)
    check("mobile: bottom navigation visible, side panels hidden", mp.get_by_role("navigation", name="Workspace").is_visible() and not mp.get_by_role("complementary", name="Layers").is_visible())
    mp.get_by_role("button", name="Layers").click()
    check("mobile: layers open as a sheet", mp.get_by_role("complementary", name="Layers").is_visible() and mp.get_by_role("button", name=re.compile("^Points")).is_visible())
    mp.screenshot(path="/tmp/shots/p3-mobile-layers.png")
    mp.get_by_role("button", name=re.compile("^Points")).click(); mp.get_by_role("button", name="Close layers").click()
    check("mobile: no horizontal overflow", mp.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0)
    check("mobile: attribution is visible above the bottom navigation", attribution_visible(mp))
    tb = mp.get_by_role("toolbar", name="Map tools").bounding_box(); nv = mp.get_by_role("navigation", name="Workspace").bounding_box()
    check("mobile: toolbar sits above the bottom navigation", tb and nv and tb["y"] + tb["height"] <= nv["y"] + 1, f"{tb} {nv}")
    check("mobile: toolbar buttons are touch-sized (>= 44px)", min(b.bounding_box()["height"] for b in mp.get_by_role("toolbar", name="Map tools").get_by_role("button").all()) >= 44)
    mp.get_by_role("button", name="Add point").tap(); mp.wait_for_timeout(200)
    before = int(sql(f"select count(*) from features where project_id='{pid}'")); mp.touchscreen.tap(200, 380)
    check("mobile: tapping the map places a point and opens the form as a sheet", seen(mp.get_by_role("heading", name="New point")), page=mp)
    mp.fill("#draft-title", "Phone pin"); mp.get_by_role("button", name="Save feature").tap()
    seen(mp.get_by_test_id("feature-title"))
    check("mobile: a point captured by touch is saved", int(sql(f"select count(*) from features where project_id='{pid}'")) == before + 1 and sql("select count(*) from features where title='Phone pin'") == "1", page=mp)
    mp.screenshot(path="/tmp/shots/p3-mobile.png")
    br.close()

    for k, e in errs.items():
        real = [x for x in e if "favicon" not in x and "404" not in x]
        check(f"no console errors for {k}", not real, str(real[:3]))
    check("no console errors on mobile", not [x for x in merr if "favicon" not in x], str(merr[:3]))
finally:
    st.stop()

fails = [n for n, ok in results if not ok]
print(f"\n{len(results)-len(fails)}/{len(results)} checks passed")
if fails:
    print("FAILED:", fails); print(open("/tmp/e2e/next3.log").read()[-1200:])
