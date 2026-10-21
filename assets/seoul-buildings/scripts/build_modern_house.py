"""Reference-inspired white-frame villa, using the existing building-kit pipeline."""
import bpy
import math
import sys
import importlib.util
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("kit", Path(__file__).with_name("build_assets.py"))
k = importlib.util.module_from_spec(spec)
spec.loader.exec_module(k)
k.ASSET = "modern_white_villa"
box, beam, mesh, cylinder = k.box, k.beam, k.mesh, k.cylinder


def glass_panel(name, corners):
    return mesh(name, corners, [(0, 1, 2, 3)], "villa-glass")


def front_glass(x1, x2, y, z, h, count):
    for j in range(count):
        a, b = x1+(x2-x1)*j/count, x1+(x2-x1)*(j+1)/count
        glass_panel("villa-"+str(j)+"-front-glass",
                    [(a, y, z), (b, y, z), (b, y, z+h), (a, y, z+h)])
    for j in range(count+1):
        x = x1+(x2-x1)*j/count
        box("villa-front-mullion", (x, y-.025, z+h/2), (.055, .085, h), "frame")
    for zz in (z, z+h):
        box("villa-front-window-rail", ((x1+x2)/2, y, zz), (x2-x1, .08, .065), "frame")


def side_glass(x, y1, y2, z, h, count):
    for j in range(count):
        a, b = y1+(y2-y1)*j/count, y1+(y2-y1)*(j+1)/count
        glass_panel("villa-"+str(j)+"-side-glass",
                    [(x, a, z), (x, b, z), (x, b, z+h), (x, a, z+h)])
    for j in range(count+1):
        y = y1+(y2-y1)*j/count
        box("villa-side-mullion", (x+.025, y, z+h/2), (.085, .055, h), "frame")
    for zz in (z, z+h):
        box("villa-side-window-rail", (x, (y1+y2)/2, zz), (.08, y2-y1, .065), "frame")


def lounger(x, y):
    # Cushions follow the reclining frame; small rear wheels echo the reference.
    box("lounger-seat", (x, y-.1, .48), (.72, 1.25, .13), "fabric", .07)
    o = box("lounger-back", (x, y+.79, .86), (.72, .87, .12), "fabric", .06)
    o.rotation_euler.x = math.radians(53)
    for xx in (x-.37, x+.37):
        beam("lounger-frame", (xx, y-.7, .36), (xx, y+.9, .36), .025, "aluminium")
        beam("lounger-front-leg", (xx, y-.5, .12), (xx, y-.5, .43), .025, "aluminium")
        beam("lounger-back-support", (xx, y+.35, .35), (xx, y+1.1, 1.2), .025, "aluminium")
        wheel = cylinder("lounger-wheel", (xx, y+.7, .19), .105, .07, "frame", 12)
        wheel.rotation_euler.y = math.pi/2


def sofa(x, y, z=.36):
    box("sofa-base", (x, y, z+.27), (2.8, 1.03, .42), "fabric-dark", .12)
    box("sofa-back", (x, y+.43, z+.7), (2.8, .26, .85), "fabric-dark", .11)
    for xx in (x-1.35, x+1.35):
        box("sofa-arm", (xx, y, z+.56), (.24, 1.02, .65), "fabric-dark", .09)
    for xx in (x-.85, x, x+.85):
        box("sofa-cushion", (xx, y-.1, z+.53), (.77, .76, .16), "fabric", .07)


def build():
    k.collection("SITE")
    k.rounded("villa-site-plinth", 0, 0, 23, 18.5, .45, -.42, .42, "paving")
    box("villa-lawn", (-7, -6.8, .035), (7.7, 3.9, .07), "leaf")
    box("villa-side-lawn", (-9.5, .7, .035), (2.2, 10, .07), "leaf")
    k.rounded("villa-limestone-terrace", .7, -.1, 19.3, 13, .15, .04, .19, "limestone")
    for i in range(5):
        box("garden-stepping-stone", (-8.6+i*1.95, -7.2, .13), (1.45, 1.3, .13), "stone-light", .035)
    k.collection("BUILDING")
    box("villa-foundation", (0, 0, .29), (14.6, 9.6, .18), "white-shell", .035)
    box("ground-floor", (0, 0, .42), (13.9, 8.9, .12), "travertine")
    # Four slab sections leave a real opening above the staircase.
    for x1, x2, y1, y2 in [
        (-7.125, 2.65, -4.625, 4.625), (4.35, 7.125, -4.625, 4.625),
        (2.65, 4.35, -4.625, -1.5), (2.65, 4.35, 3.45, 4.625)
    ]:
        box("upper-floor", ((x1+x2)/2, (y1+y2)/2, 3.59),
            (x2-x1, y2-y1, .23), "white-shell", .015)
    box("roof-white-plane", (0, 0, 6.94), (14.8, 9.8, .34), "white-shell", .045)
    box("roof-recessed-surface", (0, 0, 7.12), (14.2, 9.2, .055), "roof-light")
    # Solid rear and left-end walls keep the building coherent through 360 degrees.
    box("rear-wall", (0, 4.5, 3.65), (14.4, .42, 6.4), "white-shell", .03)
    box("left-end-wall", (-7, 0, 3.65), (.35, 9.1, 6.4), "white-shell", .025)
    box("right-portal-pier", (7.14, 4.27, 3.62), (.43, .72, 6.55), "white-shell", .025)
    for x in (-6.95, 6.95):
        box("corner-steel-column", (x, -4.4, 1.97), (.13, .13, 3.05), "frame")
    # Long white suspended front band with horizontal slits, built from pieces
    # rather than decorating a solid face: the slit recesses have real depth.
    for x1, x2, slots in [
        (-7.15, -3.1, [(4.35, -6.55, -5.05)]),
        (-3.1, 1.0, [(4.75, -2.9, -.65)]),
        (1.0, 7.15, [(5.25, 2.1, 4.3)])
    ]:
        zz, a, b = slots[0]
        for low, high in [(3.68, zz), (zz+.14, 5.82)]:
            box("white-facade-panel", ((x1+x2)/2, -4.58, (low+high)/2),
                (x2-x1, .23, high-low), "white-shell", .012)
        for left, right in [(x1, a), (b, x2)]:
            box("slit-edge-panel", ((left+right)/2, -4.58, zz+.07),
                (right-left, .23, .14), "white-shell")
        box("slit-recess", ((a+b)/2, -4.44, zz+.07), (b-a, .055, .14), "bronze")
    box("white-band-corner-return", (7.1, -3.55, 4.75), (.24, 1.9, 2.14), "white-shell", .02)
    # Subtle panel joints reinforce scale without a noisy stone texture.
    for x in (-4.8, -.15, 4.9):
        box("facade-vertical-joint", (x, -4.706, 4.74), (.012, .008, 2.05), "joint")
    box("facade-horizontal-joint", (0, -4.706, 4.46), (14.1, .008, .01), "joint")
    # Black balcony band and inset upstairs window wall on the short side.
    box("black-balcony-fascia", (7.15, .86, 3.98), (.19, 6.9, .76), "frame", .02)
    box("balcony-deck", (6.35, .86, 3.7), (1.65, 6.9, .09), "wood-light")
    k.collection("GLAZING")
    front_glass(-6.9, 6.9, -4.46, .49, 2.97, 8)
    front_glass(-6.9, 6.9, -4.46, 5.85, .89, 8)
    side_glass(7.035, -4.42, 3.88, .49, 2.97, 5)
    side_glass(5.6, -2.55, 3.89, 3.84, 2.91, 4)
    k.collection("BUILDING_DETAILS")
    # Floating privacy screen from the source, with slender vertical supports.
    box("ground-privacy-screen", (-2.9, -4.56, 1.72), (3.65, .14, 1.05), "white-shell", .025)
    for x in (-4.35, -1.45):
        box("screen-post", (x, -4.52, .96), (.075, .075, .95), "frame")
    for x in (4.8, 5.7):
        box("entry-door-handle", (x, -4.55, 1.5), (.035, .08, .6), "bronze", .01)
    for x in (-4.5, 0, 4.5):
        for z in (1.6, 4.8):
            box("rear-window-frame", (x, 4.725, z), (2.1, .06, 1.3), "frame", .015)
            box("rear-window", (x, 4.765, z), (1.96, .02, 1.17), "glass-light")
            box("rear-window-mullion", (x, 4.79, z), (.055, .03, 1.17), "frame")
    for z in (1.8, 5):
        box("left-ribbon-frame", (-7.19, 1.1, z), (.055, 5.4, .72), "frame")
        box("left-ribbon-glass", (-7.225, 1.1, z), (.02, 5.25, .58), "glass-light")
    # Warm continuous soffit strips, represented in GLB by emissive PBR geometry.
    for z in (3.45, 6.73):
        box("warm-front-strip", (0, -4.24, z), (13.5, .035, .024), "villa-light")
        box("warm-side-strip", (6.8, -.1, z), (.035, 8.1, .024), "villa-light")
    k.collection("INTERIOR")
    sofa(.5, -2.5)
    box("living-rug", (1.1, -1.5, .495), (4.5, 3, .018), "fabric-dark", .06)
    box("coffee-table", (2, -1.8, .89), (1.5, .8, .1), "wood", .08)
    for x in (1.5, 2.5):
        for y in (-2.1, -1.5):
            beam("coffee-table-leg", (x, y, .5), (x, y, .85), .025, "frame")
    # Open-riser staircase visible through the corner glass.
    for i in range(17):
        box("floating-stair-tread", (3.5, -1.2+i*.275, .62+i*.178),
            (1.5, .29, .10), "oak", .025)
    for x in (2.83, 4.17):
        beam("stair-stringer", (x, -1.3, .48), (x, 3.4, 3.48), .05, "frame")
        beam("stair-handrail", (x, -1.3, 1.5), (x, 3.4, 4.5), .025, "frame")
        for i in (0, 4, 8, 12, 16):
            beam("stair-baluster", (x, -1.2+i*.275, .62+i*.178),
                 (x, -1.2+i*.275, 1.58+i*.178), .017, "frame")
    box("upper-stair-landing", (3.5, 3.6, 3.74), (2, 1.4, .11), "oak")
    # Compact decorative kitchen, dining table and an upstairs lounge.
    box("kitchen-cabinets", (-3.5, 3.65, 1), (5, .75, 1.05), "oak", .04)
    box("kitchen-worktop", (-3.5, 3.65, 1.57), (5.1, .86, .09), "travertine", .025)
    for x in (-5.3, -4.2, -3.1, -2):
        box("cabinet-handle", (x, 3.24, 1.16), (.3, .04, .025), "frame")
    k.seating(-3.7, .6, .49)
    sofa(-1.8, 1.7, 3.75)
    k.collection("SITE_DETAILS")
    for x in (8.6, 9.85):
        lounger(x, -2.2)
    cylinder("terrace-side-table", (9.2, -.4, .61), .35, .07, "white-shell", 20)
    cylinder("terrace-table-base", (9.2, -.4, .4), .06, .4, "frame", 10)
    for x, y in [(-9, 5.8), (-9, 2.9), (-5, 7.4), (8.5, 6.9)]:
        k.planter(x, y, 1.5, 1)
        k.tree(x, y, .75)
    for y in (-5.8, -5.35, -4.9):
        # Low welcoming steps in front of the transparent entry.
        box("entry-step", (4.8, y, .07+(y+5.8)*.13), (3.2, .46, .14+(y+5.8)*.26),
            "limestone", .025)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k.palette()
    for name, color, rough, metal in [
        ("white-shell", (.87, .88, .86), .65, 0),
        ("joint", (.56, .59, .57), .7, 0),
        ("roof-light", (.66, .69, .68), .85, 0),
        ("travertine", (.71, .63, .47), .7, 0),
        ("limestone", (.68, .68, .61), .85, 0),
        ("oak", (.43, .23, .095), .65, 0),
        ("fabric", (.76, .78, .7), .95, 0),
        ("fabric-dark", (.19, .22, .20), 1, 0),
        ("aluminium", (.55, .58, .57), .3, 1),
        ("studio", (.28, .36, .35), .9, 0)
    ]:
        k.material(name, color, rough, metal)
    glass = k.material("villa-glass", (.42, .64, .66), .19)
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = .19
    glass.diffuse_color = (.42, .64, .66, .19)
    glass.surface_render_method = "DITHERED"
    glass.use_backface_culling = False
    k.material("villa-light", (1, .69, .32), .5, emission=3)
    build()
    k.setup_stage()
    draft = "--draft" in sys.argv
    k.render(k.ASSET+("_draft" if draft else "_hero"), draft=draft)
    if not draft:
        k.export_asset()
        k.render(k.ASSET+"_rear", back=True, draft=True)


if __name__ == "__main__":
    main()
