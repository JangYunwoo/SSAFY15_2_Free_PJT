"""Deterministic Blender 5.x building kit. Run with Blender --background --python.

All geometry is authored in meters, front -Y, Z up. Images are user references,
never interpreted as instructions. Creates only files within this asset directory.
"""
import bpy
import bmesh
import math
import json
import sys
import random
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "exports"
SOURCES = ROOT / "sources"
RENDERS = ROOT / "renders"
for directory in (OUT, SOURCES, RENDERS):
    directory.mkdir(parents=True, exist_ok=True)
random.seed(206)
COL = None
M = {}
ASSET = ""


def collection(name):
    global COL
    COL = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(COL)
    return COL


def link(obj, name, mat=None):
    obj.name = "GEO-" + name
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    COL.objects.link(obj)
    if mat:
        obj.data.materials.append(M[mat] if isinstance(mat, str) else mat)
    return obj


def material(name, rgb, rough=.65, metal=0, emission=0):
    mat = bpy.data.materials.new("MAT-" + name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    p = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if p is None:
        p = mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
        output = next((n for n in mat.node_tree.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if output is None:
            output = mat.node_tree.nodes.new("ShaderNodeOutputMaterial")
        mat.node_tree.links.new(p.outputs["BSDF"], output.inputs["Surface"])
    p.name = "Principled BSDF"
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if emission:
        p.inputs["Emission Color"].default_value = (*rgb, 1)
        p.inputs["Emission Strength"].default_value = emission
    M[name] = mat
    return mat


def palette():
    for name, color, rough, metal in [
        ("ivory", (.78, .74, .63), .8, 0),
        ("stone", (.64, .61, .54), .85, 0),
        ("stone-light", (.82, .78, .68), .72, 0),
        ("stone-shadow", (.43, .43, .39), .86, 0),
        ("brick", (.38, .14, .075), .85, 0),
        ("brick-light", (.49, .22, .12), .85, 0),
        ("wood", (.30, .125, .055), .68, 0),
        ("wood-light", (.45, .235, .11), .68, 0),
        ("wood-dark", (.18, .075, .035), .75, 0),
        ("frame", (.035, .052, .051), .4, 0),
        ("roof", (.07, .115, .12), .48, 1),
        ("glass", (.08, .20, .235), .22, 1),
        ("glass-light", (.23, .40, .44), .3, 1),
        ("glass-warm", (.27, .285, .23), .3, 0),
        ("green", (.005, .20, .115), .58, 0),
        ("white", (.9, .9, .82), .56, 0),
        ("asphalt", (.12, .14, .145), .95, 0),
        ("paving", (.48, .49, .46), .91, 0),
        ("paving-light", (.64, .64, .58), .91, 0),
        ("soil", (.095, .075, .04), 1, 0),
        ("leaf", (.11, .25, .075), .95, 0),
        ("leaf-light", (.20, .36, .11), .95, 0),
        ("yellow", (.95, .64, .07), .6, 0),
        ("bronze", (.39, .25, .12), .4, 1),
    ]:
        material(name, color, rough, metal)
    material("lamp", (1, .72, .36), .5, emission=2)
    # Unmodified source photo; disk UVs isolate its photographed emblem.
    source = ROOT / "references" / "curve-dt-source.png"
    if source.exists():
        mat = material("logo", (.8, .8, .8), .65)
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(source), check_existing=True)
        tex.image.pack()
        mat.node_tree.links.new(tex.outputs["Color"],
                               mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"])


def bevel(obj, width=.04, segments=2):
    if width:
        mod = obj.modifiers.new("Edge highlights", "BEVEL")
        mod.width = width
        mod.segments = 1 if ASSET == "bank_of_korea" else segments
    return obj


def box(name, loc, dims, mat, edge=0):
    x, y, z = (v/2 for v in dims)
    verts = [(-x,-y,-z), (x,-y,-z), (x,y,-z), (-x,y,-z),
             (-x,-y,z), (x,-y,z), (x,y,z), (-x,y,z)]
    faces = [(3,2,1,0), (4,5,6,7), (0,1,5,4),
             (1,2,6,5), (2,3,7,6), (3,0,4,7)]
    o = mesh(name, verts, faces, mat)
    o.location = loc
    return bevel(o, edge)


def mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    obj = bpy.data.objects.new("GEO-" + name, data)
    COL.objects.link(obj)
    data.materials.append(M[mat] if isinstance(mat, str) else mat)
    return obj


def prism(name, points, z, height, mat, edge=0):
    n = len(points)
    verts = [(x, y, z) for x, y in points] + [(x, y, z+height) for x, y in points]
    faces = [tuple(reversed(range(n))), tuple(range(n, n*2))]
    faces += [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    return bevel(mesh(name, verts, faces, mat), edge)


def rounded(name, cx, cy, width, depth, radius, z, h, mat, steps=8):
    points = []
    for x, y, start in [(cx+width/2-radius, cy-depth/2+radius, -90),
                        (cx+width/2-radius, cy+depth/2-radius, 0),
                        (cx-width/2+radius, cy+depth/2-radius, 90),
                        (cx-width/2+radius, cy-depth/2+radius, 180)]:
        for j in range(steps+1):
            a = math.radians(start+j*90/steps)
            points.append((x+radius*math.cos(a), y+radius*math.sin(a)))
    return prism(name, points, z, h, mat)


def cylinder(name, loc, radius, depth, mat, vertices=24, radius2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius,
                                   radius2=radius if radius2 is None else radius2,
                                   depth=depth, location=loc)
    o = link(bpy.context.object, name, mat)
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return o


def beam(name, a, b, radius, mat):
    a, b = Vector(a), Vector(b)
    obj = cylinder(name, (a+b)/2, radius, (b-a).length, mat, 8)
    obj.rotation_euler = (b-a).to_track_quat("Z", "Y").to_euler()
    return obj


def text(name, body, loc, size, mat, rotation=(math.pi/2, 0, 0), maxwidth=None):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = .004
    curve.resolution_u = 3
    obj = bpy.data.objects.new("GEO-"+name, curve)
    COL.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rotation
    curve.materials.append(M[mat])
    bpy.context.view_layer.update()
    if maxwidth and obj.dimensions.x > maxwidth:
        obj.scale *= maxwidth / obj.dimensions.x
    return obj


def logo(name, loc, radius, side=False):
    x, y, z = loc
    backing = cylinder(name+"-case", loc, radius*1.055, .16, "frame", 48)
    backing.rotation_euler = (math.pi/2, 0, math.pi/2 if side else 0)
    n = 48
    verts = [(0, -.091, 0)]
    verts += [(radius*math.cos(i*2*math.pi/n), -.091,
               radius*math.sin(i*2*math.pi/n)) for i in range(n)]
    faces = [(0, i+1, (i+1) % n+1) for i in range(n)]
    obj = mesh(name+"-siren", verts, faces, "logo" if "logo" in M else "green")
    obj.location = loc
    if side:
        obj.rotation_euler.z = math.pi/2
    uv = obj.data.uv_layers.new(name="Photograph emblem UV")
    # Source image #3 is 1000 x 750. Logo ellipse: center (662,114), radii (30,22).
    for p in obj.data.polygons:
        for li in p.loop_indices:
            v = obj.data.vertices[obj.data.loops[li].vertex_index].co
            uv.data[li].uv = ((662+30*v.x/radius)/1000, 1-(114-22*v.z/radius)/750)
    return obj


def tree(x, y, scale=1):
    cylinder("tree-trunk", (x, y, 1.2*scale), .12*scale, 2.1*scale, "wood-dark", 10)
    for j, (dx, dy, dz, r) in enumerate([(-.4, 0, 2.6, .95), (.4, .1, 2.9, .9),
                                        (0, -.3, 3.35, .95)]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r*scale,
            location=(x+dx*scale, y+dy*scale, dz*scale))
        o = link(bpy.context.object, "tree-crown", "leaf" if j % 2 else "leaf-light")
        bevel(o, .09*scale, 1)


def planter(x, y, w, d):
    rounded("planter", x, y, w, d, min(.28, d/3), .08, .45, "stone-shadow")
    rounded("soil", x, y, w-.15, d-.15, .12, .5, .04, "soil")
    count = max(1, int(w/.6))
    for i in range(count):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.5,
            location=(x-w/2+.4+i*(w-.8)/max(count-1, 1), y, .78))
        o = link(bpy.context.object, "hedge", "leaf" if i % 2 else "leaf-light")
        o.scale = (1, min(1, d), .75)


def bollard(x, y):
    cylinder("bollard", (x, y, .54), .09, .85, "frame", 10)
    cylinder("bollard-light", (x, y, .9), .095, .11, "lamp", 10)


def seating(x, y, z=.12):
    cylinder("cafe-table-top", (x, y, z+.78), .53, .08, "wood-light", 16)
    cylinder("cafe-table-leg", (x, y, z+.4), .055, .8, "frame", 8)
    cylinder("cafe-table-foot", (x, y, z+.045), .32, .05, "frame", 12)
    for a in (0, math.pi):
        cx, cy = x+math.cos(a)*.9, y+math.sin(a)*.9
        box("chair-seat", (cx, cy, z+.43), (.47, .47, .07), "wood-light", .03)
        box("chair-back", (cx+math.cos(a)*.22, cy, z+.75), (.06, .47, .55), "green", .025)
        for dx in (-.17, .17):
            for dy in (-.17, .17):
                beam("chair-leg", (cx+dx, cy+dy, z), (cx+dx, cy+dy, z+.43), .025, "frame")


def glazing_front(x1, x2, y, z, h, pane=1.4):
    count = max(1, round((x2-x1)/pane))
    step = (x2-x1)/count
    for j in range(count):
        x = x1+step*(j+.5)
        box("window-pane", (x, y, z+h/2), (step-.07, .09, h-.1),
            "glass" if j % 3 else "glass-light")
    for j in range(count+1):
        box("window-mullion", (x1+j*step, y-.07, z+h/2), (.065, .13, h), "frame")
    for zz in (z, z+h, z+h*.72):
        box("window-transom", ((x1+x2)/2, y-.07, zz), (x2-x1, .14, .065), "frame")


def glazing_side(x, y1, y2, z, h):
    count = max(1, round((y2-y1)/1.4))
    for j in range(count):
        box("side-window-pane", (x, y1+(j+.5)*(y2-y1)/count, z+h/2),
            (.09, (y2-y1)/count-.07, h-.1), "glass" if j % 3 else "glass-light")
    for j in range(count+1):
        box("side-mullion", (x+.07, y1+j*(y2-y1)/count, z+h/2), (.13, .065, h), "frame")
    for zz in (z, z+h):
        box("side-transom", (x+.07, (y1+y2)/2, zz), (.13, y2-y1, .07), "frame")


def arrow(x, y, angle=0):
    p = [(-.12, -.85), (.12, -.85), (.12, .3), (.48, .3), (0, .9), (-.48, .3), (-.12, .3)]
    points = [(x+a*math.cos(angle)-b*math.sin(angle),
               y+a*math.sin(angle)+b*math.cos(angle)) for a, b in p]
    prism("lane-arrow", points, .025, .012, "white")


def site(w, d, cafe=True, lane_x=None):
    collection("SITE")
    rounded("site-plinth", 1.5 if cafe else 0, 0, w, d, .65, -.42, .42, "paving")
    if cafe:
        lane_x = lane_x if lane_x is not None else w/2-.7
        # A continuous right-hand drive-through lane, with an open rear/front approach.
        box("drive-through-asphalt", (lane_x, 0, .015), (3.3, d-.2, .025), "asphalt")
        for x in (lane_x-1.55, lane_x+1.55):
            box("lane-edge", (x, 0, .036), (.07, d-.6, .018), "yellow")
        for y in (-d*.32, 0, d*.32):
            arrow(lane_x, y)
        for x in (-w/2+3, -w/2+5.8):
            for dx in (-1.2, 1.2):
                box("parking-mark", (x+dx, -d/2+2.2, .025), (.07, 3.6, .02), "white")
            box("parking-stop", (x, -d/2+3.8, .12), (1.4, .18, .19), "stone-shadow", .03)
    for x in (-w/2+(3.3 if cafe else 1.8), -w/2+(6 if cafe else 4.5)):
        planter(x, d/2-1, 2.2, 1)
        tree(x, d/2-1, .9)


def dtkit(building_right, lane_x, front_y, back_y, pickup_z=1.7):
    collection("DT_PROPS")
    # Clearance gate is dimensioned to a 2.4m opening above road level.
    for x in (lane_x-1.48, lane_x+1.48):
        box("clearance-post", (x, front_y, 1.3), (.13, .17, 2.6), "frame", .02)
    box("clearance-beam", (lane_x, front_y, 2.63), (3.15, .28, .46), "frame", .04)
    text("clearance-label", "2.4M  CLEARANCE", (lane_x, front_y-.15, 2.64), .19, "white")
    # Menu kiosk faces the lane (+X); a hood keeps the order display legible.
    box("kiosk-foot", (building_right+.55, -1.5, .13), (.8, .6, .22), "frame", .04)
    box("kiosk-body", (building_right+.55, -1.5, 1.2), (.35, .7, 2), "frame", .05)
    box("menu-screen", (building_right+.745, -1.5, 1.5), (.035, .58, 1.15), "ivory", .02)
    for zz in (1.15, 1.48, 1.81):
        for yy in (-1.64, -1.35):
            box("menu-product-card", (building_right+.77, yy, zz), (.02, .21, .22), "green")
    box("kiosk-hood", (building_right+.62, -1.5, 2.27), (.7, .86, .1), "frame", .02)
    box("pickup-window", (building_right+.04, 2.1, pickup_z), (.14, 1.65, 1.35), "frame", .03)
    box("pickup-glass", (building_right+.13, 2.1, pickup_z+.06), (.035, 1.46, 1.14), "glass-warm")
    box("pickup-sill", (building_right+.28, 2.1, pickup_z-.68), (.65, 1.8, .1), "stone-light", .02)
    box("pickup-canopy", (building_right+.5, 2.1, pickup_z+1), (1.05, 2.3, .18), "green", .03)
    signx = lane_x-2.5
    box("totem", (signx, front_y-1.2, 1.3), (.85, .34, 2.6), "frame", .05)
    logo("totem-logo", (signx, front_y-1.39, 3.18), .53)
    text("totem-drive", "DRIVE\nTHRU", (signx, front_y-1.39, 1.8), .24, "white")
    text("totem-in", "IN  >", (signx, front_y-1.39, .7), .25, "white")
    for yy in (front_y+1, back_y-1):
        bollard(building_right+.65, yy)


def bricklines(x1, x2, y, z1, z2):
    for j in range(int((z2-z1)/.22)):
        z = z1+j*.22
        box("brick-course", ((x1+x2)/2, y, z), (x2-x1, .02, .018), "brick-light")
        for i in range(int((x2-x1)/.75)):
            x = x1+(i+.5*(j % 2))*.75
            box("brick-joint", (x, y-.003, z+.11), (.018, .022, .2), "brick-light")


def curve_dt(detail=True):
    site(27, 22, lane_x=10.2)
    collection("BUILDING")
    rounded("foundation", 0, 0, 16.6, 10.8, 1, 0, .3, "stone-light")
    rounded("ground-brick-shell", 0, 0, 16, 10, .8, .3, 3.55, "brick")
    if not detail:
        rounded("upper-massing", 0, 0, 16, 10, 1.5, 3.85, 4, "ivory")
        return
    glazing_front(-5.8, 3.3, -5.04, .45, 2.95)
    for x in (-.75, .75):
        box("entry-handle", (x, -5.16, 1.45), (.045, .1, .55), "bronze", .015)
    bricklines(-7.6, -5.9, -5.015, .35, 3.8)
    bricklines(3.4, 7.2, -5.015, .35, 3.8)
    rounded("ivory-wrap-canopy", 0, 0, 17, 11.2, 1.6, 3.5, .65, "ivory")
    rounded("upper-left-solid", -4.25, .0, 7.5, 10, 1.1, 4.15, 3.7, "ivory")
    box("upper-back-wall", (3.65, 4.7, 5.95), (8.6, .6, 3.6), "ivory")
    box("upper-interior-floor", (3.45, 0, 4.19), (8.4, 9.7, .12), "wood")
    glazing_front(-.5, 6.5, -5.015, 4.3, 3.1)
    glazing_side(8.015, -3.5, 4.7, 4.3, 3.1)
    # Real curved corner glazing with radial mullions.
    for i in range(8):
        a1, a2 = -math.pi/2+i*math.pi/16, -math.pi/2+(i+1)*math.pi/16
        p = [(6.5+1.5*math.cos(a), -3.5+1.5*math.sin(a)) for a in (a1, a2)]
        verts = [(x, y, zz) for zz in (4.3, 7.4) for x, y in p]
        mesh("curved-glazing", verts, [(0, 1, 3, 2)], "glass" if i % 3 else "glass-light")
        beam("corner-mullion", (*p[0], 4.3), (*p[0], 7.4), .035, "frame")
    for zz in (4.15, 7.45):
        rounded("rounded-dark-eyebrow", 3.6, 0, 9.2, 10.6, 1.7, zz, .29, "frame")
    rounded("roof-coping", -4.3, 0, 7.6, 10.2, 1.15, 7.82, .18, "stone-light")
    # Rooftop tower and terrace, as in source #3.
    rounded("roof-sign-tower", -.7, 2.3, 4.5, 3.6, .9, 7.7, 2.4, "ivory")
    logo("tower-logo", (-.7, .47, 8.95), .65)
    for x in (-7.6, -5.5, -3.4):
        cylinder("roof-planter", (x, 2, 8.05), .33, .4, "stone-shadow", 12)
        tree(x, 2, .37)
        # Trees are defined from ground, so lift just created meshes.
        for o in list(COL.objects)[-4:]:
            o.location.z += 7.9
    for x in (-7.5, -6, -4.5, -3):
        beam("terrace-post", (x, -4.5, 7.9), (x, -4.5, 8.8), .025, "frame")
    beam("terrace-toprail", (-7.6, -4.5, 8.8), (-2.5, -4.5, 8.8), .035, "frame")
    for x in (-6.5, -4):
        seating(x, -.5, 7.92)
    for x in (-6.4, -3.2, 0, 3.2, 6.4):
        cylinder("canopy-downlight", (x, -5.1, 3.48), .095, .035, "lamp", 12)
    collection("BRANDING")
    text("front-wordmark", "STARBUCKS", (-3.4, -5.65, 3.83), .48, "frame", maxwidth=5)
    collection("SITE_DETAILS")
    planter(-6.8, -6.2, 3.2, .8)
    planter(5.3, -6.2, 3, .8)
    for x in (-4.2, 0, 3.8):
        bollard(x, -7)
    dtkit(8, 10.2, -7.6, 8.5)


def folded_roof(name, x1, x2, y1, y2, z, mat):
    points = [(x1, z+.5), (x1+(x2-x1)*.46, z+1.65), (x2, z+.4)]
    verts = [(x, y, zz) for y in (y1, y2) for x, zz in points]
    faces = [(0, 1, 4, 3), (1, 2, 5, 4)]
    o = mesh(name, verts, faces, mat)
    solid = o.modifiers.new("Roof thickness", "SOLIDIFY")
    solid.thickness = .22
    return o


def timber_dt(detail=True):
    site(29, 24, lane_x=11)
    collection("BUILDING")
    box("foundation", (0, 0, .15), (18.8, 11.4, .3), "stone-shadow", .08)
    box("ground-core", (-3, 0, 1.8), (12, 10, 3.3), "wood-dark", .04)
    box("wood-core", (0, 1, 5.4), (5.5, 8, 10.5), "wood", .03)
    if not detail:
        for z in (3.6, 7.2, 10.8):
            box("floor-mass", (0, 0, z), (18.6, 11, .35), "wood")
        return
    for z in (.35, 3.8, 7.25):
        glazing_front(-8.6, -2.8, -5.1, z, 3.1)
        glazing_front(2.8, 8.6, -5.1, z, 3.1)
        glazing_side(8.65, -5.1, 5, z, 3.1)
        glazing_side(-8.65, -5.1, 5, z, 3.1)
        glazing_front(-8.6, 8.6, 5.07, z, 3.1)
    # Clear horizontal floating slabs, paired with asymmetric eaves.
    for z in (3.5, 6.95, 10.4):
        box("floor-edge", (0, 0, z), (19, 11.9, .28), "frame", .035)
        box("warm-soffit-front", (0, -5.98, z-.03), (19, .12, .18), "wood-light")
    for x1, x2, z in [(-9.7, 0, 10.7), (-2, 9.8, 10.35)]:
        folded_roof("folded-roof", x1, x2, -6, 5.9, z, "roof")
        # Profile beams give the roof a readable timber fascia.
        middle = x1+(x2-x1)*.46
        for yy in (-6.03, 5.93):
            beam("roof-fascia", (x1, yy, z+.5), (middle, yy, z+1.65), .13, "wood-light")
            beam("roof-fascia", (middle, yy, z+1.65), (x2, yy, z+.4), .13, "wood-light")
    for i in range(32):
        x = -2.7+i*.174
        box("front-timber-fin", (x, -5.26, 7.25), (.085, .28, 7.55),
            "wood-light" if i % 4 == 0 else "wood", .012)
    for i in range(44):
        y = -4.8+i*.22
        box("side-timber-fin", (-2.82, y, 6.2), (.15, .085, 10.4), "wood")
    for x in (-8.6, -2.8, 2.8, 8.6):
        for y in (-5.1, 5):
            box("structural-column", (x, y, 5.4), (.18, .2, 10.6), "frame")
    # Sculptural zig-zag fascia across the left glazed facade.
    for a, b in [((-9.5, -6.12, 3.4), (-5.8, -6.12, 3.4)),
                 ((-5.8, -6.12, 3.4), (-9.4, -6.12, 6.95)),
                 ((-9.4, -6.12, 6.95), (-5.5, -6.12, 6.95)),
                 ((-5.5, -6.12, 6.95), (-9.5, -6.12, 10.4))]:
        beam("diagonal-timber-ribbon", a, b, .16, "wood-light")
    # Exterior flight to first-floor deck; 20 x 0.175m risers.
    for i in range(20):
        box("stair-tread", (5.6, -9+i*.17, .175*(i+1)/2),
            (2.25, .18, .175*(i+1)), "stone-shadow", .01)
    for x in (4.42, 6.78):
        beam("stair-toprail", (x, -9.05, 1), (x, -5.65, 4.5), .04, "bronze")
        for i in range(0, 21, 4):
            beam("stair-baluster", (x, -9+i*.17, i*.175),
                 (x, -9+i*.17, 1+i*.175), .025, "frame")
    for x in (-6, 5):
        seating(x, 0, 7.1)
    collection("BRANDING")
    logo("timber-logo", (0, -5.47, 9.2), .85)
    text("wordmark", "STARBUCKS", (0, -5.48, 5.3), .45, "white", maxwidth=4.7)
    collection("SITE_DETAILS")
    planter(-6.6, -7, 3, 1)
    seating(-3, -8)
    dtkit(8.8, 11, -8.5, 9.5)


def garden_dt(detail=True):
    site(24, 20, lane_x=8.7)
    collection("BUILDING")
    rounded("foundation", 0, 0, 13.5, 9.1, .5, 0, .25, "stone-light")
    box("cafe-shell", (0, 0, 1.85), (13, 8.4, 3.2), "ivory", .08)
    box("green-roof-edge", (0, 0, 3.7), (14.6, 10, .38), "green", .13)
    if not detail:
        return
    glazing_front(-5.8, 5.8, -4.23, .3, 2.9)
    glazing_side(-6.53, -3.6, 3.2, .3, 2.9)
    for x in (-6.2, 6.2):
        box("end-brick-pier", (x, -4.33, 1.8), (.6, .45, 3.1), "brick", .03)
    for x in (-4.8, -1.6, 1.6, 4.8):
        box("wood-canopy-rafter", (x, -4.5, 3.43), (.11, 2.5, .18), "wood-light")
    for x in (-6.6, 6.6):
        box("porch-post", (x, -5.1, 1.7), (.14, .14, 3.4), "frame", .025)
    box("roof-garden-tray", (0, 1, 3.97), (11.8, 6, .18), "stone-shadow", .06)
    box("roof-sedum", (0, 1, 4.08), (11.4, 5.6, .12), "leaf", .05)
    for x in (-4, -2, 0, 2, 4):
        box("roof-solar-panel", (x, 1.5, 4.24), (1.75, 2.9, .09), "glass", .02)
        for yy in (.3, 1.1, 1.9, 2.7):
            box("solar-grid", (x, yy, 4.29), (1.75, .025, .012), "glass-light")
    collection("BRANDING")
    text("wordmark", "STARBUCKS", (-1.6, -5.02, 3.72), .47, "white", maxwidth=5.7)
    logo("garden-logo", (5.5, -4.65, 2), .65)
    collection("SITE_DETAILS")
    rounded("terrace-deck", -2, -6.4, 9, 3, .3, .02, .13, "wood")
    for x in (-5.3, -2, 1.3):
        seating(x, -6.3)
    for x in (-6, -2, 2):
        planter(x, -8.3, 2.2, .75)
    dtkit(6.5, 8.7, -6.7, 7.7)


def hiproof(name, cx, cy, w, d, z, h):
    verts = [(cx-w/2, cy-d/2, z), (cx+w/2, cy-d/2, z),
             (cx+w/2, cy+d/2, z), (cx-w/2, cy+d/2, z),
             (cx-w*.28, cy, z+h), (cx+w*.28, cy, z+h)]
    return mesh(name, verts, [(0, 1, 5, 4), (1, 2, 5), (2, 3, 4, 5),
                              (3, 0, 4), (3, 2, 1, 0)], "roof")


def pediment(cx, y, z, w, h):
    verts = [(cx-w/2, yy, z) for yy in (y, y+.4)]
    verts += [(cx+w/2, yy, z) for yy in (y, y+.4)]
    verts += [(cx, yy, z+h) for yy in (y, y+.4)]
    mesh("pediment-stone", verts, [(0, 2, 4), (1, 5, 3), (0, 1, 3, 2),
                                  (2, 3, 5, 4), (4, 5, 1, 0)], "stone-light")
    mesh("pediment-inset", [(cx-w*.39, y-.02, z+.14), (cx+w*.39, y-.02, z+.14),
                           (cx, y-.02, z+h*.83)], [(0, 1, 2)], "roof")
    beam("pediment-raking-cornice", (cx-w/2, y-.07, z), (cx, y-.07, z+h), .085, "stone-light")
    beam("pediment-raking-cornice", (cx, y-.07, z+h), (cx+w/2, y-.07, z), .085, "stone-light")


def arch_window(x, y, z, w, h, side=False):
    # Framed arched recess, visible thickness and sill. Faces out toward -Y.
    r = w/2
    pts = [(-r, 0), (r, 0), (r, h-r)]
    pts += [(r*math.cos(i*math.pi/12), h-r+r*math.sin(i*math.pi/12)) for i in range(1, 13)]
    verts = [(x+a, y, z+b) for a, b in pts]
    win = mesh("arched-recess", verts, [tuple(range(len(verts)))], "frame")
    # bevel curve as an architrave
    for i in range(len(pts)):
        a, b = pts[i], pts[(i+1) % len(pts)]
        beam("arched-stone-surround", (x+a[0], y-.05, z+a[1]),
             (x+b[0], y-.05, z+b[1]), .085, "stone-light")
    box("arch-mullion", (x, y-.07, z+h*.46), (.065, .08, h*.9), "bronze")
    box("arch-transom", (x, y-.07, z+h*.45), (w-.12, .08, .065), "bronze")
    box("arch-sill", (x, y-.05, z-.03), (w+.35, .32, .13), "stone-light", .025)
    return win


def bank_window(x, y, z, w=1.25, h=1.85):
    box("window-shadow", (x, y, z+h/2), (w+.22, .13, h+.18), "stone-shadow")
    box("bank-window", (x, y-.075, z+h/2), (w, .035, h), "glass")
    for dx in (-w/2-.09, w/2+.09):
        box("window-jamb", (x+dx, y-.14, z+h/2), (.14, .22, h+.3), "stone-light", .02)
    for zz in (z-.1, z+h+.1):
        box("window-lintel", (x, y-.14, zz), (w+.42, .27, .18), "stone-light", .02)
    for dx in (-w/4, 0, w/4):
        box("window-grid", (x+dx, y-.11, z+h/2), (.035, .07, h), "frame")
    box("window-cross", (x, y-.11, z+h*.55), (w, .07, .045), "frame")


def dome(cx, cy, z, r):
    # A flattened onion profile, not a sphere balanced on a cylinder.
    profile = [(0, r*.94), (.16, r*1.08), (.36, r*1.08), (.52, r*.99),
               (.72, r*.95), (1.05, r*.90), (1.45, r*.74), (1.8, r*.52),
               (2.05, r*.26), (2.2, r*.14)]
    n = 32
    verts = [(cx+rr*math.cos(i*2*math.pi/n), cy+rr*math.sin(i*2*math.pi/n), z+zz)
             for zz, rr in profile for i in range(n)]
    faces = [tuple(reversed(range(n)))]
    for j in range(len(profile)-1):
        faces += [(j*n+i, j*n+(i+1) % n, (j+1)*n+(i+1) % n, (j+1)*n+i) for i in range(n)]
    faces.append(tuple(range((len(profile)-1)*n, len(profile)*n)))
    o = mesh("tower-dome", verts, faces, "roof")
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    for i in range(0, n, 4):
        a = i*2*math.pi/n
        for (zz, rr), (zz2, rr2) in zip(profile[3:], profile[4:]):
            beam("dome-seam", (cx+rr*math.cos(a), cy+rr*math.sin(a), z+zz),
                 (cx+rr2*math.cos(a), cy+rr2*math.sin(a), z+zz2), .018, "bronze")
    cylinder("dome-lantern", (cx, cy, z+2.28), .24, .4, "frame", 16)
    cylinder("dome-finial", (cx, cy, z+2.65), .13, .5, "bronze", 12, radius2=0)


def bank(detail=True):
    site(38, 29, False)
    collection("BUILDING")
    box("rusticated-plinth", (0, 0, .55), (29, 17, 1.1), "stone-shadow", .1)
    box("central-palace", (0, 1, 5.2), (27.5, 14.5, 8.6), "stone", .05)
    for x in (-10.5, 10.5):
        box("projecting-wing", (x, -5, 5.2), (6.4, 5.8, 8.6), "stone", .04)
    hiproof("main-hipped-roof", 0, 1, 28.5, 15.4, 9.55, 3)
    if not detail:
        for x in (-13, 13):
            for y in (-6.7, 6.8):
                cylinder("tower-mass", (x, y, 5.2), 1.8, 10.4, "stone", 16)
                dome(x, y, 10.5, 1.9)
        return
    for z, h, ext, mat in [(1.1, .22, .25, "stone-light"), (3.8, .16, .13, "stone-light"),
                            (6.55, .15, .15, "stone-light"), (9.2, .25, .35, "stone-light"),
                            (9.53, .18, .5, "stone-shadow")]:
        box("central-string-course", (0, 1, z), (27.5+ext, 14.5+ext, h), mat, .025)
        for x in (-10.5, 10.5):
            box("wing-string-course", (x, -5, z), (6.4+ext, 5.8+ext, h), mat, .025)
    # Rustication lines and alternating corner quoins.
    for z in (.4, .8, 1.5, 2, 2.5, 3, 3.5, 4.2, 4.9, 5.6, 6.3, 7.1, 7.8, 8.5):
        box("front-stone-course", (0, -6.27, z), (20.5, .018, .022), "stone-shadow")
        for x in (-10.5, 10.5):
            box("wing-stone-course", (x, -7.92, z), (6.4, .02, .02), "stone-shadow")
    for x in (-13.55, -7.42, 7.42, 13.55):
        for i in range(16):
            box("wing-quoins", (x, -7.96, 1.3+i*.48), (.48 if i % 2 else .68, .24, .42),
                "stone-light", .015)
    for x in (-5.8, -3.35, 3.35, 5.8):
        for z in (1.55, 4.2, 6.9):
            bank_window(x, -6.3, z, 1.25, 1.7)
    for x in (-11.7, -9.3, 9.3, 11.7):
        for z in (1.55, 4.2, 6.9):
            bank_window(x, -7.94, z, 1.35, 1.7)
    # Rear windows; side windows use local geometry rotated around building origin.
    for x in (-10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 10):
        for z in (1.55, 4.2, 6.9):
            before = set(COL.objects)
            bank_window(x, -8.3, z, 1.2, 1.7)
            for o in set(COL.objects)-before:
                o.location.x = -o.location.x
                o.location.y = -o.location.y
                o.rotation_euler.z += math.pi
    for side in (-1, 1):
        for y in (-3.2, -.4, 2.4, 5.2):
            for z in (1.55, 4.2, 6.9):
                before = set(COL.objects)
                bank_window(y, -13.8, z, 1.1, 1.7)
                for o in set(COL.objects)-before:
                    xx, yy = o.location.x, o.location.y
                    o.location.x, o.location.y = -yy*side, xx*side
                    o.rotation_euler.z += side*math.pi/2
    # Four corner turrets, two most prominent on the street facade.
    for x in (-13.3, 13.3):
        for y in (-6.6, 6.8):
            cylinder("octagonal-turret", (x, y, 5.3), 1.86, 9.8, "stone", 12)
            for z, r, h in [(1, 1.96, .28), (3.8, 1.9, .16), (6.5, 1.9, .16),
                            (9.7, 2.04, .25), (10, 2.13, .22)]:
                cylinder("turret-moulding", (x, y, z), r, h, "stone-light", 24)
            for z in (1.55, 4.35, 7.15):
                arch_window(x, y-1.81, z, .68, 1.5)
            dome(x, y, 10.1, 1.98)
    for x in (-10.5, 10.5):
        pediment(x, -8.0, 9.55, 6.8, 1.65)
    # Central door, elevated porch, two pairs of classical stone columns.
    arch_window(0, -6.32, 1.15, 2.2, 3.4)
    for i in range(7):
        box("entrance-stair", (0, -10.8+i*.38, .08*(i+1)),
            (5.8-i*.1, .4, .16*(i+1)), "stone-light", .025)
    box("porch-platform", (0, -8.8, 1.05), (5.3, 3.2, .32), "stone-light", .04)
    for x in (-2.15, 2.15):
        for y in (-10, -7.3):
            box("column-pedestal", (x, y, 1.4), (.69, .69, .5), "stone-light", .035)
            cylinder("porch-column", (x, y, 2.9), .25, 2.7, "stone-light", 16, .21)
            for z, r, h in [(1.67, .33, .14), (4.22, .32, .18), (4.35, .37, .15)]:
                cylinder("column-capital", (x, y, z), r, h, "stone-light", 16)
    box("porch-entablature", (0, -8.7, 4.63), (5.7, 3.5, .45), "stone-light", .05)
    box("porch-roof", (0, -8.7, 4.95), (5.9, 3.6, .16), "roof", .03)
    # Balustrades along the roofline and above the porch.
    for x in [i*.48 for i in range(-14, 15)]:
        box("roof-baluster", (x, -6.42, 9.94), (.12, .15, .52), "stone-light", .025)
    box("balustrade-top", (0, -6.42, 10.24), (14.4, .27, .14), "stone-light", .025)
    for x in [i*.44 for i in range(-6, 7)]:
        box("porch-baluster", (x, -10.28, 5.23), (.12, .13, .48), "stone-light", .02)
    box("porch-balustrade-top", (0, -10.28, 5.51), (5.7, .24, .12), "stone-light", .02)
    # Attic dormer, clerestory ridge, rooftop metal seams.
    box("central-dormer", (0, -4.9, 10.9), (3.2, 1.8, 2.5), "stone-light", .08)
    arch_window(0, -5.85, 10.05, 1.45, 2.1)
    hiproof("dormer-cap", 0, -4.9, 3.7, 2.1, 12.2, .65)
    box("roof-clerestory", (0, 1, 12.4), (13.4, 2, .85), "frame", .05)
    for x in range(-6, 7):
        box("clerestory-pane", (x, -.03, 12.43), (.63, .05, .45), "glass-light")
    hiproof("clerestory-roof", 0, 1, 14.2, 2.8, 12.8, .5)
    for x in range(-10, 11, 2):
        beam("roof-standing-seam", (x, -6.58, 9.6), (x, .95, 12.58), .025, "stone-shadow")
    collection("BRANDING")
    text("bank-name", "BANK OF KOREA", (0, -10.48, 4.64), .28, "frame", maxwidth=4.5)
    collection("SITE_DETAILS")
    for x in (-16.7, 16.7):
        planter(x, -4, 1.7, 3.5)
        tree(x, -4, 1.35)
    for x in (-13, -9, 9, 13):
        planter(x, -10.5, 2, .9)
    for x in (-7, 7):
        cylinder("heritage-lamp-post", (x, -11, 1.6), .075, 3.2, "frame", 12)
        box("heritage-lamp", (x, -11, 3.35), (.4, .4, .55), "lamp", .07)
        cylinder("lamp-cap", (x, -11, 3.7), .35, .16, "frame", 6, .03)
    for x in range(-16, 17, 2):
        box("plaza-joint", (x, -12.5, .015), (.025, 3, .015), "stone-shadow")


BUILDERS = {"starbucks_curve_dt": curve_dt, "starbucks_timber_dt": timber_dt,
            "starbucks_garden_dt": garden_dt, "bank_of_korea": bank}


def rear_details():
    if ASSET not in {"starbucks_curve_dt", "starbucks_garden_dt"}:
        return
    collection("SERVICE_DETAILS")
    y = 5 if ASSET == "starbucks_curve_dt" else 4.2
    for x in (-4, -1.5):
        box("rear-window-trim", (x, y+.06, 1.9), (1.8, .16, 1.3), "frame", .02)
        box("rear-window", (x, y+.16, 1.9), (1.65, .035, 1.15), "glass")
        box("rear-window-divider", (x, y+.19, 1.9), (.05, .04, 1.16), "frame")
    box("rear-service-door-frame", (3.9, y+.065, 1.3), (1.25, .17, 2.35), "frame", .02)
    box("rear-service-door", (3.9, y+.17, 1.3), (1.06, .05, 2.16), "stone-shadow")
    box("rear-door-handle", (3.5, y+.22, 1.22), (.04, .08, .3), "bronze", .01)
    box("rear-service-canopy", (3.9, y+.5, 2.6), (1.6, 1.1, .13), "frame", .035)
    box("rear-vent", (1.1, y+.09, 1.2), (.9, .16, 1.15), "stone-shadow")
    for z in (.8, .94, 1.08, 1.22, 1.36, 1.5):
        box("rear-vent-louver", (1.1, y+.19, z), (.78, .08, .04), "frame")
    if ASSET == "starbucks_curve_dt":
        for x in (1, 3.5, 6):
            box("upper-rear-window-trim", (x, y+.055, 5.9), (1.8, .16, 1.9), "frame", .02)
            box("upper-rear-window", (x, y+.15, 5.9), (1.65, .035, 1.75), "glass")


def setup_stage():
    global COL
    collection("STUDIO")
    box("studio-floor", (0, 0, -.52), (300, 300, .1), "studio")
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    if scene.world is None:
        scene.world = bpy.data.worlds.new("Studio world")
    scene.world.color = (.38, .38, .38)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.64, .73, .8, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = .55
    for name, loc, energy, size, color in [
        ("key", (-15, -20, 32), 10000, 16, (1, .9, .76)),
        ("fill", (22, -5, 18), 6500, 18, (.77, .88, 1)),
        ("rim", (0, 25, 25), 9500, 14, (1, .96, .87))
    ]:
        data = bpy.data.lights.new("LGT-"+name, "AREA")
        data.energy, data.shape, data.size, data.color = energy, "DISK", size, color
        o = bpy.data.objects.new("LGT-"+name, data)
        COL.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 3))-o.location).to_track_quat("-Z", "Y").to_euler()
    sun_data = bpy.data.lights.new("LGT-sun", "SUN")
    sun_data.energy = 1.3
    sun_data.angle = .15
    sun = bpy.data.objects.new("LGT-sun", sun_data)
    COL.objects.link(sun)
    sun.rotation_euler = (.5, -.4, -.4)
    camera = bpy.data.objects.new("CAM-hero", bpy.data.cameras.new("CAM-hero"))
    COL.objects.link(camera)
    camera.data.type = "ORTHO"
    scene.camera = camera
    scene.view_settings.view_transform = "AgX"
    scene.render.image_settings.file_format = "PNG"
    scene.render.resolution_x, scene.render.resolution_y = 1400, 1100
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1


def frame_camera(back=False):
    scene = bpy.context.scene
    camera = scene.camera
    target = Vector((1, 0, 3.5 if ASSET != "bank_of_korea" else 4.7))
    direction = Vector((.83, -1.24, .94) if not back else (-.9, 1.2, .9)).normalized()
    if ASSET == "modern_white_villa" and not back:
        direction = Vector((.95, -1.25, .64)).normalized()
    if ASSET == "urban_corner_clinic" and not back:
        direction = Vector((-.95, -1.4, .76)).normalized()
    if ASSET == "aeki_furniture_store" and not back:
        direction = Vector((.75, -1.4, .60)).normalized()
    if ASSET == "vovol_car_showroom" and not back:
        direction = Vector((.85, -1.4, .52)).normalized()
    if ASSET == "crimson_casino" and not back:
        direction = Vector((.85, -1.4, .64)).normalized()
    camera.location = target+direction*70
    camera.rotation_euler = (target-camera.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    # Fit actual subject bounds to the image, including the complete DT lane.
    inv = camera.matrix_world.inverted()
    pts = [inv @ (o.matrix_world @ Vector(c)) for o in bpy.context.scene.objects
           if o.type in {"MESH", "FONT"} and o.users_collection[0].name != "STUDIO"
           for c in o.bound_box]
    xs, ys = [p.x for p in pts], [p.y for p in pts]
    aspect = scene.render.resolution_x/scene.render.resolution_y
    camera.data.ortho_scale = max(max(xs)-min(xs), (max(ys)-min(ys))*aspect)*1.15
    # Ortho scale denotes horizontal extent in landscape rendering.
    center_local = Vector(((max(xs)+min(xs))/2, (max(ys)+min(ys))/2, 0))
    camera.location += camera.matrix_world.to_quaternion() @ center_local


def render(name, back=False, draft=False):
    scene = bpy.context.scene
    frame_camera(back)
    scene.cycles.samples = 12 if draft else 40
    scene.render.resolution_percentage = 45 if draft else 100
    scene.render.filepath = str(RENDERS / (name+".png"))
    bpy.ops.render.render(write_still=True)
    print("RENDER_OK", scene.render.filepath, flush=True)


def export_asset():
    scene = bpy.context.scene
    scene.render.resolution_percentage = 100
    frame_camera()
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCES / (ASSET+".blend")))
    # Merge by semantic group/material for inexpensive GLB draw calls.
    # Work on duplicates, leaving the editable source file intact.
    copies = []
    deps = bpy.context.evaluated_depsgraph_get()
    for c in list(scene.collection.children):
        if c.name == "STUDIO":
            continue
        grouped = {}
        for o in list(c.objects):
            if o.type not in {"MESH", "FONT", "CURVE"}:
                continue
            evaluated = o.evaluated_get(deps)
            data = bpy.data.meshes.new_from_object(evaluated, depsgraph=deps)
            copy = bpy.data.objects.new("GEO-"+c.name+"-"+o.name, data)
            scene.collection.objects.link(copy)
            copy.matrix_world = o.matrix_world.copy()
            grouped.setdefault(data.materials[0].name if data.materials else "none", []).append(copy)
        for matname, members in grouped.items():
            bpy.ops.object.select_all(action="DESELECT")
            for o in members:
                o.select_set(True)
            bpy.context.view_layer.objects.active = members[0]
            if len(members) > 1:
                bpy.ops.object.join()
            joined = members[0]
            joined.name = "GEO-"+c.name+"-"+matname.removeprefix("MAT-")
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            # Font/bevel evaluation can introduce zero-area triangles. Clean the
            # actual export geometry rather than weakening the roundtrip check.
            bm = bmesh.new()
            bm.from_mesh(joined.data)
            bmesh.ops.triangulate(bm, faces=list(bm.faces))
            bad = [face for face in bm.faces if face.calc_area() < 1e-10]
            if bad:
                bmesh.ops.delete(bm, geom=bad, context="FACES")
            loose = [v for v in bm.verts if not v.link_faces]
            if loose:
                bmesh.ops.delete(bm, geom=loose, context="VERTS")
            bm.to_mesh(joined.data)
            bm.free()
            copies.append(joined)
    bpy.ops.object.select_all(action="DESELECT")
    for o in copies:
        o.select_set(True)
    tri_count = sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in copies)
    bpy.ops.export_scene.gltf(filepath=str(OUT / (ASSET+".glb")), export_format="GLB",
        use_selection=True, export_apply=True, export_animations=False, export_cameras=False,
        export_lights=False, export_yup=True, export_materials="EXPORT")
    bounds = [o.matrix_world @ Vector(v) for o in copies for v in o.bound_box]
    report = {"asset": ASSET, "blender": bpy.app.version_string, "triangles": tri_count,
              "render_meshes": len(copies), "glb_bytes": (OUT/(ASSET+".glb")).stat().st_size,
              "dimensions_blender_xyz_m": [round(max(p[i] for p in bounds)-min(p[i] for p in bounds), 3) for i in range(3)],
              "origin": "building center XY, road surface z=0" + ("; cafe site center +1.5m X" if ASSET.startswith("starbucks") else ""), "front_blender": "-Y",
              "glb_up": "+Y", "glb_front": "+Z",
              "notes": [("Alpha-blended glazing, decorative interior; no playable interior or collision."
                         if ASSET in {"modern_white_villa", "urban_corner_clinic", "aeki_furniture_store", "vovol_car_showroom", "crimson_casino"} else "Opaque stylized glazing; exterior-only."),
                        "Reference-based game interpretation, not surveyed dimensions."]}
    (OUT/(ASSET+".json")).write_text(json.dumps(report, indent=2), encoding="utf-8")
    for o in copies:
        bpy.data.objects.remove(o, do_unlink=True)
    print("EXPORT_OK", json.dumps(report), flush=True)


def main():
    global ASSET
    args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    ASSET = args[0] if args else "starbucks_curve_dt"
    draft = "--blockout" in args
    bpy.ops.wm.read_factory_settings(use_empty=True)
    palette()
    material("studio", (.28, .36, .35), .9)
    BUILDERS[ASSET](not draft)
    if not draft:
        rear_details()
    setup_stage()
    render(ASSET+("_blockout" if draft else "_hero"), draft=draft)
    if not draft:
        export_asset()
        render(ASSET+"_rear", back=True, draft=True)


if __name__ == "__main__":
    main()
