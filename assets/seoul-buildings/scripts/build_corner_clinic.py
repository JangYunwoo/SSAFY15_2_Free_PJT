"""Reference-inspired urban corner clinic. Local Blender background builder."""
import bpy
import math
import sys
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("kit", Path(__file__).with_name("build_assets.py"))
k = importlib.util.module_from_spec(spec)
spec.loader.exec_module(k)
k.ASSET = "urban_corner_clinic"
box, beam, mesh, cylinder = k.box, k.beam, k.mesh, k.cylinder
FONT = None


def label(name, body, loc, size, mat="clinic-bronze", side=False):
    o = k.text(name, body, loc, size, mat,
               rotation=(math.pi/2, 0, -math.pi/2 if side else 0))
    if any(ord(c) > 127 for c in body):
        o.data.font = FONT
    return o


def glazing(name, axis, plane, a, b, z, h, count, mat="clinic-glass"):
    for i in range(count):
        lo, hi = a+(b-a)*i/count, a+(b-a)*(i+1)/count
        points = ([(lo, plane, z), (hi, plane, z), (hi, plane, z+h), (lo, plane, z+h)]
                  if axis == "front" else
                  [(plane, lo, z), (plane, hi, z), (plane, hi, z+h), (plane, lo, z+h)])
        mesh(name+"-glass", points, [(0, 1, 2, 3)], mat)
    for i in range(count+1):
        t = a+(b-a)*i/count
        loc = (t, plane-.025, z+h/2) if axis == "front" else (plane-.025, t, z+h/2)
        box(name+"-mullion", loc, (.055, .075, h), "frame")
    for zz in (z, z+h):
        if axis == "front":
            box(name+"-rail", ((a+b)/2, plane, zz), (b-a, .07, .055), "frame")
        else:
            box(name+"-rail", (plane, (a+b)/2, zz), (.07, b-a, .055), "frame")


def flower(x, y, z, side=False, scale=1):
    # Four open rounded petals, matching the reference's small bronze emblem.
    for cx, cz in [(-.16, 0), (.16, 0), (0, .16), (0, -.16)]:
        data = bpy.data.curves.new("petal", "CURVE")
        data.dimensions = "3D"
        data.bevel_depth = .025*scale
        data.bevel_resolution = 1
        sp = data.splines.new("POLY")
        sp.points.add(19)
        for j, p in enumerate(sp.points):
            t = j*2*math.pi/20
            a, b = (cx+.15*math.cos(t))*scale, (cz+.15*math.sin(t))*scale
            p.co = (x if side else x+a, y+a if side else y, z+b, 1)
        sp.use_cyclic_u = True
        o = bpy.data.objects.new("GEO-clinic-emblem", data)
        k.COL.objects.link(o)
        data.materials.append(k.M["clinic-bronze"])


def screen_segment(a, b, bottom, top):
    dx, dy = b[0]-a[0], b[1]-a[1]
    length = math.hypot(dx, dy)
    count = math.ceil(length/.18)
    for i in range(count+1):
        x, y = a[0]+dx*i/count, a[1]+dy*i/count
        box("roof-screen-picket", (x, y, (bottom+top)/2), (.022, .022, top-bottom), "screen-metal")
    for zz in (bottom, bottom+.9, top):
        beam("roof-screen-rail", (*a, zz), (*b, zz), .035, "screen-metal")
    bays = max(1, round(length/2))
    for i in range(bays+1):
        x, y = a[0]+dx*i/bays, a[1]+dy*i/bays
        box("roof-screen-post", (x, y, (bottom+top)/2), (.075, .075, top-bottom+.08), "screen-metal")
        if i < bays:
            x2, y2 = a[0]+dx*(i+1)/bays, a[1]+dy*(i+1)/bays
            beam("roof-screen-diagonal", (x, y, bottom+.12), (x2, y2, top-.12), .026, "screen-metal")


def build():
    k.collection("SITE")
    k.rounded("urban-pavement", 0, 0, 13.4, 10.5, .25, -.35, .35, "paving")
    box("entrance-podium", (1, -1.5, .16), (8.7, 5.2, .32), "stone-light", .035)
    for x in range(-6, 7):
        box("pavement-seam", (x, -4.9, .006), (.012, .62, .006), "joint")
    for x in (-5, 4.7):
        box("drain-grate", (x, -4.5, .018), (.7, .42, .025), "frame")
        for i in range(6):
            box("drain-slot", (x-.28+i*.11, -4.5, .035), (.025, .35, .008), "screen-metal")

    k.collection("BUILDING")
    # Narrow urban footprint with a recessed parking bay and glazed lobby.
    box("rear-core", (0, 2.9, 5.4), (10.5, .35, 10.7), "clinic-white", .02)
    box("upper-left-wall", (-5.1, 0, 7.1), (.25, 6, 6.7), "clinic-grey")
    box("right-wall", (5.1, .8, 5.4), (.25, 4.5, 10.7), "clinic-white")
    box("parking-rear", (-3.7, 1.9, 1.8), (3, .2, 3.6), "clinic-grey")
    for z in (3.7, 7.25, 10.65):
        box("white-floor-band", (0, -.1, z), (11, 6.8, .65), "clinic-white", .035)
    box("upper-roof-surface", (0, .1, 11), (10.6, 6.1, .08), "clinic-grey")
    for x in (-4.8, -2.6):
        cylinder("lobby-round-column", (x, -3, 1.84), .22, 3.68, "stone-light", 24)
    box("parking-low-brick-wall", (-5.12, .4, .7), (.22, 4.8, 1.4), "clinic-brick")
    for z in [.18+i*.19 for i in range(7)]:
        box("brick-horizontal-mortar", (-5.238, .4, z), (.012, 4.8, .018), "stone-shadow")
    for row in range(7):
        for j in range(10):
            y = -1.8+j*.48+(row%2)*.24
            box("brick-vertical-mortar", (-5.239, y, .09+row*.19), (.012, .018, .17), "stone-shadow")
    for x in (-4.8, -2.6):
        box("column-protector", (x, -3.23, .27), (.21, .055, .5), "yellow")
        for z in (.12,.28,.44):
            o=box("protector-dark-stripe", (x, -3.263, z), (.21,.012,.065), "frame")
            o.rotation_euler.y=.4
    box("ground-lobby-floor", (1.6, -.5, .36), (6.7, 6, .12), "clinic-stone")
    box("first-floor", (0, 0, 4.08), (10.2, 6, .1), "clinic-stone")
    box("terrace-deck", (0, -1.4, 7.61), (10.1, 3.5, .1), "wood-light")
    box("upper-recessed-room", (0, 2, 9.1), (10, 2, 2.7), "clinic-grey")

    k.collection("GLAZING")
    glazing("lobby", "front", -3.12, -1.8, 4.9, .43, 2.93, 5)
    glazing("lobby-corner", "side", -1.8, -3.1, 1.7, .43, 2.93, 3)
    glazing("clinic-front", "front", -3.12, -4.95, 4.95, 4.08, 2.84, 6)
    glazing("clinic-upper-recess", "front", .9, -4.9, 4.9, 7.66, 2.62, 6)
    glazing("terrace-balustrade", "front", -3.15, -5, 5, 7.66, 1.05, 7, "balcony-glass")
    glazing("terrace-side", "side", -5, -3.1, .8, 7.66, 1.05, 3, "balcony-glass")

    k.collection("BUILDING_DETAILS")
    for y in [-2.8+i*.13 for i in range(44)]:
        box("left-fluted-wall", (-5.24, y, 8.98), (.035, .028, 2.65), "screen-metal")
    for x in (-3.8, -.6, 2.8):
        cylinder("terrace-recessed-light", (x, -2.7, 10.31), .075, .025, "lamp", 12)
        cylinder("lobby-recessed-light", (x, -2.6, 3.36), .06, .025, "lamp", 12)
    # Tilted awning window with its own projecting frame.
    for x in (-1.6, -.4):
        beam("awning-side", (x, -3.18, 6.35), (x, -3.4, 5.9), .025, "frame")
    beam("awning-bottom", (-1.6, -3.4, 5.9), (-.4, -3.4, 5.9), .03, "frame")
    mesh("awning-glass", [(-1.6,-3.18,6.35),(-.4,-3.18,6.35),(-.4,-3.4,5.9),(-1.6,-3.4,5.9)], [(0,1,2,3)], "clinic-glass")
    for i in range(3):
        box("entry-step", (-1.1, -3.6-i*.27, .26-i*.075), (1.7, .28, .15), "stone-light", .015)
    for x in (-2.05, -.15):
        beam("entry-handrail", (x, -4.15, .9), (x, -3.15, 1.15), .025, "frame")
        for y in (-4.1, -3.2):
            beam("entry-post", (x, y, .1), (x, y, 1), .025, "frame")
    for x in (.3, 1):
        box("door-handle", (x, -3.2, 1.7), (.035, .08, .5), "clinic-bronze")
    for x in (-3.8, 0, 3.8):
        for z in (5.4, 8.9):
            box("rear-window-frame", (x, 3.095, z), (1.4, .06, 1.4), "frame")
            box("rear-window", (x, 3.13, z), (1.28, .02, 1.28), "glass-light")

    k.collection("ROOF_SCREEN")
    for a, b in [((-5,1), (5,1)), ((-5,1),(-5,2.8)), ((5,1),(5,2.8)), ((-5,2.8),(5,2.8))]:
        screen_segment(a, b, 11.08, 14.7)
    box("rooftop-access", (2, 2, 11.7), (2, 1.3, 1.25), "clinic-grey", .025)

    k.collection("BRANDING")
    # Capsule silhouette is a rounded extrusion rotated into the sign plane.
    for y, mat, w, h in [(-3.63, "frame", .98, 7.1), (-3.78, "clinic-white", .89, 7)]:
        o = k.rounded("vertical-clinic-sign", 0, 0, w, h, w/2, 0, .17, mat)
        o.rotation_euler.x = math.pi/2
        o.location = (-4.55, y, 7.3)
    flower(-4.55, -3.965, 10.02, scale=.9)
    for i, ch in enumerate("강남서연성형외과"):
        label("vertical-hangul", ch, (-4.55, -3.97, 9.36-i*.51), .43)
    label("sign-english", "GANGNAM\nSEOYON\nPLASTIC\nSURGERY", (-4.55, -3.97, 4.53), .105)
    box("side-clinic-sign", (-5.28, -.4, 5.7), (.07, 5, 2.3), "clinic-white", .02)
    flower(-5.33, -.4, 6.3, side=True, scale=1.2)
    label("side-hangul", "강남서연성형외과", (-5.34, -.4, 5.55), .38, side=True)
    label("side-english", "GANGNAM SEOYON\nPLASTIC SURGERY", (-5.34, -.4, 4.98), .19, side=True)
    box("entrance-sign", (4, -3.65, 3.97), (1.7, .35, .42), "clinic-white", .06)
    label("entrance", "ENTRANCE", (4, -3.84, 3.97), .16, "frame")
    label("front-clinic-label", "강남서연성형외과", (2.9, -3.515, 3.69), .17, "frame")
    p = cylinder("parking-disc", (-4.55, -3.27, 2.65), .43, .09, "frame", 32)
    p.rotation_euler.x = math.pi/2
    label("parking-letter", "P", (-4.55, -3.33, 2.65), .62, "clinic-white")

    k.collection("INTERIOR")
    box("reception-counter", (3, -1.2, .96), (2.5, .7, 1.15), "clinic-white", .07)
    box("reception-top", (3, -1.2, 1.57), (2.6, .8, .08), "wood-light", .03)
    for x in (-.8, .4, 1.6):
        box("waiting-seat", (x, 1.3, .72), (.85, .72, .35), "clinic-fabric", .09)
        box("waiting-back", (x, 1.61, 1.04), (.85, .16, .65), "clinic-fabric", .06)
    box("upstairs-reception", (2, 0, 4.7), (2.4,.75,1.15), "clinic-white", .04)
    for x in (-3.5, -2.3):
        box("upstairs-chair", (x, -1.8, 4.6), (.8,.75,.8), "clinic-fabric", .09)
    for x, y, z in [(3.8,-2, .4),(-.8,-2,.4),(3.9,-2,7.68),(-3.5,-1.8,7.68),(4,-2,4.12)]:
        cylinder("plant-pot", (x, y, z+.25), .26, .5, "clinic-stone", 16, radius2=.33)
        for i in range(5):
            a=i*math.tau/5
            beam("plant-stem",(x,y,z+.4),(x+.28*math.cos(a),y+.28*math.sin(a),z+1.2),.025,"leaf")
            o=k.box("plant-leaf",(x+.28*math.cos(a),y+.28*math.sin(a),z+1.2),(.15,.45,.045),"leaf",.02)
            o.rotation_euler=(.4, .4, a)
    for x in (-2.7, 2.5):
        k.seating(x, -1.2, 7.68)


def main():
    global FONT
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k.palette()
    FONT = bpy.data.fonts.load("C:/Windows/Fonts/malgunbd.ttf")
    for name, color, rough, metal in [
        ("clinic-white",(.88,.89,.87),.6,0),("clinic-grey",(.39,.42,.42),.8,0),
        ("screen-metal",(.53,.57,.57),.42,.55),("clinic-bronze",(.21,.15,.09),.45,.25),
        ("clinic-stone",(.62,.59,.5),.8,0),("clinic-fabric",(.35,.42,.38),.9,0),
        ("joint",(.4,.44,.43),.8,0),("studio",(.28,.36,.35),.9,0)
    ]:
        k.material(name,color,rough,metal)
    k.material("clinic-brick", (.34,.27,.23), .9)
    for name, alpha in [("clinic-glass",.27),("balcony-glass",.18)]:
        mat=k.material(name,(.42,.66,.68),.21)
        mat.diffuse_color=(.42,.66,.68,alpha)
        mat.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value=alpha
        mat.surface_render_method="DITHERED"
    build()
    # Mesh text preserves Korean glyphs without a font dependency in deliverables.
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.context.scene.objects:
        if o.type == "FONT":
            o.select_set(True)
            bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target="MESH")
    k.setup_stage()
    draft="--draft" in sys.argv
    k.render(k.ASSET+("_draft" if draft else "_hero"),draft=draft)
    if not draft:
        k.export_asset()
        k.render(k.ASSET+"_rear",back=True,draft=True)


if __name__ == "__main__":
    main()
