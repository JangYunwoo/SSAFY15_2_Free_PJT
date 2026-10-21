"""AEKI furniture megastore, built from geometry without source-photo textures."""
import bpy
import math
import sys
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("kit", Path(__file__).with_name("build_assets.py"))
k = importlib.util.module_from_spec(spec)
spec.loader.exec_module(k)
k.ASSET = "aeki_furniture_store"
box, beam, mesh, cylinder = k.box, k.beam, k.mesh, k.cylinder
FONT = None


def label(name, body, loc, size, mat, side=False):
    o=k.text(name,body,loc,size,mat,rotation=(math.pi/2,0,math.pi/2 if side else 0))
    o.data.font=FONT
    o.data.extrude=.015
    return o


def glass(name, side, plane, a, b, z, h, count):
    for i in range(count):
        lo,hi=a+(b-a)*i/count,a+(b-a)*(i+1)/count
        pts=([(lo,plane,z),(hi,plane,z),(hi,plane,z+h),(lo,plane,z+h)]
             if not side else [(plane,lo,z),(plane,hi,z),(plane,hi,z+h),(plane,lo,z+h)])
        mesh(name+"-pane",pts,[(0,1,2,3)],"aeki-glass")
    for i in range(count+1):
        t=a+(b-a)*i/count
        box(name+"-mullion",(t,plane-.04,z+h/2) if not side else (plane+.04,t,z+h/2),
            (.09,.09,h),"aeki-aluminium")
    for zz in (z,z+h,z+h*.6):
        box(name+"-transom",((a+b)/2,plane,zz) if not side else (plane,(a+b)/2,zz),
            (b-a,.1,.09) if not side else (.1,b-a,.09),"aeki-aluminium")


def cart(x,y):
    for dx in (-.32,.32):
        for dy in (-.45,.45):
            o=cylinder("cart-wheel",(x+dx,y+dy,.22),.1,.07,"frame",10)
            o.rotation_euler.y=math.pi/2
        beam("cart-frame",(x+dx,y-.45,.3),(x+dx,y+.52,1.02),.018,"aeki-aluminium")
    for z,w,d in [(.53,.58,.7),(1,.76,1)]:
        for dy in (-d/2,d/2):
            beam("cart-basket-rim",(x-w/2,y+dy,z),(x+w/2,y+dy,z),.018,"aeki-aluminium")
        for dx in (-w/2,w/2):
            beam("cart-basket-rim",(x+dx,y-d/2,z),(x+dx,y+d/2,z),.018,"aeki-aluminium")
    for i in range(7):
        t=i/6-.5
        for sign in (-1,1):
            beam("cart-basket-wire",(x+sign*.29,y+t*.7,.53),(x+sign*.38,y+t,1),.009,"aeki-aluminium")
    beam("cart-handle",(x-.36,y+.59,1.04),(x+.36,y+.59,1.04),.035,"aeki-blue")


def flag(x,y):
    cylinder("flag-mast",(x,y,4),.055,8,"aeki-aluminium",12)
    cylinder("flag-foot",(x,y,.12),.22,.24,"stone-light",16)
    verts=[]
    for z in (6.6,7.8):
        for i in range(13):
            t=i/12
            verts.append((x+t*2,y+math.sin(t*math.tau)*.14,z-.2*t))
    mesh("blue-brand-flag",verts,[(i,i+1,i+14,i+13) for i in range(12)],"aeki-blue")
    label("flag-brand","AEKI",(x+1,y-.17,7.12),.42,"aeki-yellow")


def build():
    k.collection("SITE")
    k.rounded("retail-site-plinth",0,-4,48,40,.65,-.42,.42,"paving")
    k.rounded("forecourt-asphalt",0,-14.8,46,16,.4,.01,.055,"asphalt")
    box("store-pavement",(0,-11.5,.16),(39,5,.32),"paving-light",.06)
    for x in range(-20,22,4):
        box("parking-bay-line",(x,-20,.075),(.1,4.8,.015),"white")
    box("parking-stop-line",(0,-17.6,.075),(44,.1,.015),"white")
    for i in range(10):
        box("entrance-crosswalk",(11,-14.4-i*.33,.078),(3.2,.19,.018),"white")
    box("yellow-approach-line",(5,-15.7,.08),(27,.10,.02),"aeki-yellow")
    for x in (-17,-4):
        k.arrow(x,-17,math.pi/2)
    for x in (-22,22):
        k.planter(x,-7,1.8,7)

    k.collection("BUILDING")
    box("blue-warehouse",(-6,0,4.8),(24,20,9.6),"aeki-blue",.035)
    box("rear-right-volume",(12,5.6,4.8),(12,8.8,9.6),"aeki-blue",.035)
    # Yellow portal surrounds a genuinely open glazed entry volume.
    box("yellow-entrance-upper",(12,-4.4,8),(12,11.2,4.2),"aeki-yellow",.035)
    box("yellow-entry-left-pier",(6.6,-4.4,3.05),(1.2,11.2,6.1),"aeki-yellow",.025)
    box("entrance-lobby-floor",(12.4,-5,.36),(10.8,10,.18),"stone-light")
    box("entrance-rear-wall",(12,1.05,3.05),(12,.2,6.1),"aeki-blue")
    box("lobby-side-wall",(17.9,-.5,3.05),(.2,3,6.1),"aeki-yellow")
    box("roof-deck",(-6,0,9.65),(24.3,20.3,.16),"aeki-roof")
    box("rear-wing-roof",(12,5.7,9.65),(11.8,8.6,.16),"aeki-roof")
    for x in (-18.2,6.1):
        box("warehouse-parapet",(x,0,9.8),(.16,20.5,.35),"aeki-blue")
    for y in (-10.2,10.2):
        box("warehouse-roof-edge",(-6,y,9.8),(24.5,.14,.35),"aeki-blue")
    box("tower-roof",(12,-4.4,10.15),(12.2,11.4,.12),"aeki-roof")
    # Corrugated facade relief, coarse enough to remain readable at game scale.
    for i in range(95):
        x=-17.9+i*.25
        box("blue-front-corrugation",(x,-10.025,4.75),(.028,.045,9.3),"aeki-blue-rib")
    for i in range(78):
        y=-9.8+i*.25
        box("blue-side-corrugation",(-18.025,y,4.75),(.045,.028,9.3),"aeki-blue-rib")
    for x in (9,12,15):
        box("yellow-panel-seam",(x,-10.015,8),(.014,.018,4),"aeki-yellow-seam")

    k.collection("GLAZING")
    glass("entry-front",False,-10.07,7.25,17.92,.46,5.4,6)
    glass("entry-corner",True,18.015,-10.07,-2,.46,5.4,5)
    glass("showroom-upper-window",False,-10.09,-15,-9.2,5,2.9,4)
    for x in (10.2,12.4):
        box("sliding-door-rail",(x,-10.18,1.95),(.065,.06,2.9),"aeki-aluminium")
        box("sliding-door-handle",(x,-10.25,1.65),(.035,.09,.55),"aeki-aluminium")
    box("door-header",(11.3,-10.2,3.43),(4.5,.15,.12),"aeki-aluminium")
    # Interior tint behind the upper window avoids an exposed blue block.
    box("showroom-window-backing",(-12.1,-10.05,6.45),(5.8,.02,2.9),"glass-light")
    k.glazing_front(-16,-11,-10.13,.4,3,1.2)
    k.glazing_front(-7,-2,-10.13,.4,3,1.2)

    k.collection("BUILDING_DETAILS")
    box("long-yellow-canopy",(-6.2,-11.8,4.3),(24,3.7,.45),"aeki-yellow",.035)
    box("canopy-dark-soffit",(-6.2,-11.8,4.04),(23.6,3.4,.06),"frame")
    for x in (-17.3,-13.1,-8.9,-4.7,-.5,5.3):
        cylinder("canopy-post",(x,-13.2,2.05),.075,4.1,"aeki-aluminium",12)
        cylinder("canopy-post-base",(x,-13.2,.25),.14,.25,"stone-light",12)
        box("canopy-light",(x,-12.5,4),(1,.15,.04),"lamp")
    box("entrance-yellow-brow",(11.8,-10.8,5.85),(9.8,1.5,.18),"aeki-yellow",.025)
    # Roof ventilation and rear service features complete the reverse view.
    for x in (-11,-3):
        box("rooftop-hvac",(x,4,10.2),(3,2.2,1),"aeki-aluminium",.06)
        for j in range(7):
            box("hvac-vent",(x-1.3+j*.43,2.87,10.2),(.18,.035,.65),"frame")
    for x in (-12,0,12):
        box("loading-dock-frame",(x,10.16,2.2),(4.2,.2,4.4),"frame")
        box("loading-shutter",(x,10.28,2.15),(3.9,.05,4.1),"aeki-aluminium")
        for z in range(1,9):
            box("shutter-seam",(x,10.32,z*.46),(3.9,.018,.025),"frame")
        box("loading-bumper",(x,10.6,.35),(4.3,.6,.7),"frame",.07)
    for i in range(18):
        x=6.2+i*.69
        beam("tower-roof-rail-support",(x,-10.08,10.2),(x,-10.45,10.48),.018,"aeki-aluminium")
    for yy in (-10.15,-10.4):
        beam("tower-roof-rail",(6,yy,10.46),(18.2,yy,10.46),.018,"aeki-aluminium")

    k.collection("BRANDING")
    label("AEKI-main-brand","AEKI",(-3,-10.12,7.65),3.6,"aeki-yellow")
    label("AEKI-right-brand","AEKI",(18.03,-4.8,8),1.55,"aeki-blue",side=True)
    label("entrance-wayfinding","ENTRANCE",(12,-10.035,6.95),.64,"aeki-blue")
    label("canopy-wayfinding","AEKI  /  HOME & LIVING",(-7,-13.67,4.32),.24,"aeki-blue")
    for x in (-16,-12):
        flag(x,-15)
    box("pylon-post",(20,-10,1.8),(.22,.22,3.6),"aeki-aluminium")
    box("pylon-blue-sign",(20,-10,3.15),(2.8,.3,1.7),"aeki-blue",.08)
    label("AEKI-pylon","AEKI",(20,-10.17,3.4),.62,"aeki-yellow")
    label("pylon-parking","P  →",(20,-10.17,2.8),.38,"white")

    k.collection("SITE_DETAILS")
    for x in range(-18,20,2):
        if 8 < x < 14:
            continue
        cylinder("concrete-bollard",(x,-14.25,.49),.17,.68,"stone-light",12)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=6,radius=.17,location=(x,-14.25,.83))
        o=k.link(bpy.context.object,"bollard-rounded-cap","stone-light")
        o.scale.z=.7
    for x in (-17,-6,4):
        cylinder("forecourt-light-pole",(x,-14.7,2.8),.055,5.6,"aeki-aluminium",12)
        box("light-cross-arm",(x,-14.7,5.6),(1.3,.08,.07),"aeki-aluminium")
        for dx in (-.55,.55):
            box("light-head",(x+dx,-14.7,5.62),(.38,.25,.14),"aeki-aluminium",.04)
    for i in range(4):
        cart(-14+i*.82,-11.7)
    for x in (-16.2,-10.2):
        beam("cart-corral-post",(x,-12.4,.3),(x,-12.4,1.3),.04,"aeki-aluminium")
    beam("cart-corral-rail",(-16.2,-12.4,1.3),(-10.2,-12.4,1.3),.04,"aeki-aluminium")

    k.collection("INTERIOR")
    box("lobby-blue-feature",(16.5,-3,2.7),(2,.25,4.5),"aeki-blue")
    box("welcome-desk",(14.6,-5,1),(2.5,.8,1.2),"aeki-yellow",.05)
    label("welcome-brand","AEKI",(14.6,-5.42,1.1),.48,"aeki-blue")
    for x in (9,10.5):
        box("display-sofa-seat",(x,-6.2,.85),(1.3,1,.6),"aeki-fabric",.13)
        box("display-sofa-back",(x,-5.78,1.25),(1.3,.22,1),"aeki-fabric",.09)
    box("lobby-mat",(11,-9,.47),(4,1.5,.03),"frame")
    for x in (8,17):
        cylinder("lobby-planter",(x,-8,.8),.38,.7,"white",16)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=.65,location=(x,-8,1.65))
        k.link(bpy.context.object,"lobby-plant","leaf")


def main():
    global FONT
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k.palette()
    # This asset uses only authored geometry and PBR colors.
    if "logo" in k.M:
        bpy.data.materials.remove(k.M.pop("logo"))
    for image in list(bpy.data.images):
        if image.users == 0:
            bpy.data.images.remove(image)
    FONT=bpy.data.fonts.load("C:/Windows/Fonts/arialbd.ttf")
    for name,color,rough,metal in [
        ("aeki-blue",(.006,.075,.43),.57,0),("aeki-blue-rib",(.008,.09,.47),.55,0),
        ("aeki-yellow",(.98,.67,.008),.52,0),("aeki-yellow-seam",(.75,.46,.009),.65,0),
        ("aeki-aluminium",(.68,.72,.72),.4,.5),("aeki-roof",(.21,.29,.34),.75,.15),
        ("aeki-fabric",(.43,.52,.44),.9,0),("studio",(.28,.36,.35),.9,0)
    ]:
        k.material(name,color,rough,metal)
    mat=k.material("aeki-glass",(.37,.62,.67),.2)
    mat.diffuse_color=(.37,.62,.67,.22)
    mat.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value=.22
    mat.surface_render_method="DITHERED"
    build()
    assert all("IKEA" not in o.data.body.upper() for o in bpy.context.scene.objects if o.type=="FONT")
    assert sum("AEKI" in o.data.body for o in bpy.context.scene.objects if o.type=="FONT") == 7
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.context.scene.objects:
        if o.type=="FONT":
            o.select_set(True)
            bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target="MESH")
    k.setup_stage()
    draft="--draft" in sys.argv
    k.render(k.ASSET+("_draft" if draft else "_hero"),draft=draft)
    if not draft:
        k.export_asset()
        k.render(k.ASSET+"_rear",back=True,draft=True)


if __name__=="__main__":
    main()
