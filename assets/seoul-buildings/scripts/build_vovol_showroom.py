"""VOVOL illuminated panel showroom with modeled display vehicles."""
import bpy
import math
import sys
import importlib.util
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("kit",Path(__file__).with_name("build_assets.py"))
k=importlib.util.module_from_spec(spec)
spec.loader.exec_module(k)
k.ASSET="vovol_car_showroom"
box,mesh,beam,cylinder=k.box,k.mesh,k.beam,k.cylinder


def label(name,body,loc,size,side=False):
    o=k.text(name,body,loc,size,"vovol-letter",rotation=(math.pi/2,0,math.pi/2 if side else 0))
    o.data.font=bpy.data.fonts.get("Georgia-Bold") or bpy.data.fonts.load("C:/Windows/Fonts/georgiab.ttf")
    o.data.extrude=.012
    return o


def glass(name,side,plane,a,b,z,h,count):
    for i in range(count):
        lo,hi=a+(b-a)*i/count,a+(b-a)*(i+1)/count
        pts=([(lo,plane,z),(hi,plane,z),(hi,plane,z+h),(lo,plane,z+h)] if not side else
             [(plane,lo,z),(plane,hi,z),(plane,hi,z+h),(plane,lo,z+h)])
        mesh(name+"-glass",pts,[(0,1,2,3)],"vovol-glass")
    for i in range(count+1):
        t=a+(b-a)*i/count
        box(name+"-mullion",(t,plane-.02,z+h/2) if not side else (plane+.02,t,z+h/2),
            (.045,.045,h),"vovol-frame")


def vehicle(name,x,y,z,side=False,suv=False):
    """Generic display car, local long axis +X; no inherited vehicle branding."""
    start=set(bpy.context.scene.objects)
    body="car-pearl" if not suv else "car-silver"
    box(name+"-lower-body",(0,0,.66),(4.3,1.72,.62),body,.19)
    box(name+"-bonnet",(1.38,0,.93),(1.25,1.66,.16),body,.09)
    verts=[(-1.5,-.78,.95),(1.03,-.78,.95),(.48,-.68,1.64),(-.95,-.68,1.64),
           (-1.5,.78,.95),(1.03,.78,.95),(.48,.68,1.64),(-.95,.68,1.64)]
    mesh(name+"-cabin",verts,[(0,1,2,3),(4,7,6,5),(0,4,5,1),(3,2,6,7),(0,3,7,4),(1,5,6,2)],body)
    for sign in (-1,1):
        yy=sign*.79
        mesh(name+"-side-windows",
             [(-1.35,yy,1.02),(.91,yy,1.02),(.43,sign*.692,1.55),(-.91,sign*.692,1.55)],
             [(0,1,2,3)],"car-window")
        beam(name+"-window-pillar",(-.26,yy,1),(-.26,sign*.71,1.58),.028,body)
        box(name+"-door-handle",(.22,sign*.87,.89),(.22,.035,.035),"vovol-chrome",.01)
        box(name+"-door-handle",(-.95,sign*.87,.89),(.18,.035,.035),"vovol-chrome",.01)
        for xx in (-1.36,1.36):
            tire=cylinder(name+"-tire",(xx,sign*.87,.43),.39,.21,"car-tire",20)
            tire.rotation_euler.x=math.pi/2
            hub=cylinder(name+"-wheel",(xx,sign*.988,.43),.245,.025,"vovol-chrome",16)
            hub.rotation_euler.x=math.pi/2
            cap=cylinder(name+"-wheel-cap",(xx,sign*1.008,.43),.075,.03,"vovol-frame",12)
            cap.rotation_euler.x=math.pi/2
        box(name+"-headlight",(2.12,sign*.57,.79),(.045,.4,.15),"vovol-letter",.025)
        box(name+"-taillight",(-2.12,sign*.57,.8),(.045,.35,.15),"car-red",.02)
    mesh(name+"-windshield",[(1.045,-.7,1.02),(1.045,.7,1.02),(.49,.63,1.57),(.49,-.63,1.57)],[(0,1,2,3)],"car-window")
    mesh(name+"-rear-glass",[(-1.51,-.7,1.01),(-.96,-.62,1.56),(-.96,.62,1.56),(-1.51,.7,1.01)],[(0,1,2,3)],"car-window")
    box(name+"-grille",(2.155,0,.6),(.04,.72,.25),"car-tire",.03)
    for j in range(7):
        box(name+"-grille-slats",(2.18,-.3+j*.1,.6),(.018,.025,.2),"vovol-chrome")
    for o in set(bpy.context.scene.objects)-start:
        if suv:
            o.location.z*=1.08
            o.scale.z*=1.08
        if side:
            px,py=o.location.x,o.location.y
            o.location.x,o.location.y=-py,px
            o.rotation_euler.z+=math.pi/2
        o.location+=__import__("mathutils").Vector((x,y,z))


def display_bay(name,side,a,b,z,suv=False):
    k.collection(name)
    if not side:
        box("display-floor",((a+b)/2,-5.5,z+.1),(b-a,3,.16),"vovol-warm")
        box("display-back",((a+b)/2,-3.95,z+1.25),(b-a,.14,2.5),"vovol-warm")
        box("display-ceiling",((a+b)/2,-5.5,z+2.44),(b-a,3,.12),"vovol-warm")
        for xx in (a,b):
            box("display-side-wall",(xx,-5.5,z+1.25),(.08,3,2.5),"vovol-warm")
        vehicle(name,(a+b)/2,-5.9,z+.2,suv=suv)
        glass(name,False,-7.08,a,b,z+.18,2.25,3)
        for xx in (a+.8,b-.8):
            cylinder("display-downlight",(xx,-5.8,z+2.36),.075,.025,"lamp",12)
    else:
        box("display-floor",(10.5,(a+b)/2,z+.1),(3,b-a,.16),"vovol-warm")
        box("display-back",(8.95,(a+b)/2,z+1.25),(.14,b-a,2.5),"vovol-warm")
        box("display-ceiling",(10.5,(a+b)/2,z+2.44),(3,b-a,.12),"vovol-warm")
        for yy in (a,b):
            box("display-side-wall",(10.5,yy,z+1.25),(3,.08,2.5),"vovol-warm")
        vehicle(name,10.9,(a+b)/2,z+.2,side=True,suv=suv)
        glass(name,True,12.08,a,b,z+.18,2.25,3)


def build():
    k.collection("SITE")
    k.rounded("showroom-plinth",0,0,31,24,.4,-.42,.42,"paving")
    k.rounded("showroom-stone-base",0,0,25.2,15.2,.12,.04,.32,"stone-shadow")
    for x,y,w,d in [(2,-8.7,13,1.1),(14,2,1.3,11)]:
        k.planter(x,y,w,d)
    for i in range(9):
        box("crosswalk",(13,-10.2+i*.34,.025),(3,.18,.025),"white")
    for i in range(4):
        box("entrance-step",(-8.5,-9.2+i*.38,.05+i*.09),(4.4,.4,.1+i*.18),"vovol-warm",.02)
    for x in (-11,-6):
        beam("entry-handrail",(x,-9.4,.9),(x,-7.7,1.3),.027,"vovol-chrome")
        for y in (-9.3,-7.8):
            beam("entry-rail-post",(x,y,.1),(x,y,1.1),.027,"vovol-chrome")
    for x in (-5,0,5,10):
        k.bollard(x,-10.1)

    k.collection("BUILDING")
    box("rear-solid-wall",(0,6.94,8.9),(24,.2,17.6),"vovol-backing")
    box("left-solid-wall",(-11.94,0,8.9),(.2,14,17.6),"vovol-backing")
    box("roof-slab",(0,0,17.65),(24.2,14.2,.22),"vovol-roof",.03)
    box("roof-inset",(0,0,17.78),(23.5,13.5,.045),"vovol-roof")
    for x in (-12.08,12.08):
        box("roof-parapet",(x,0,17.87),(.1,14.25,.3),"vovol-frame")
    for y in (-7.08,7.08):
        box("roof-parapet",(0,y,17.87),(24.25,.1,.3),"vovol-frame")

    k.collection("FACADE")
    # Seven tall courses with slender dark mullions; display openings are real gaps.
    for row in range(7):
        z=.35+row*2.5
        for col in range(24):
            x=-12+col
            opening=(row==0 and 1<=col<=5) or (row==2 and (1<=col<=5 or 12<=col<=16)) or (row==4 and 12<=col<=16)
            if not opening:
                mat="vovol-blue" if row>=5 and 1<=col<=4 else "vovol-panel-"+str((row+col)%3)
                box("front-panel",(x+.5,-7,z+1.25),(.958,.09,2.455),mat,.007)
        for col in range(14):
            y=-7+col
            opening=row==2 and 1<=col<=5
            if not opening:
                mat="vovol-blue" if row>=5 and 1<=col<=5 else "vovol-panel-"+str((row+col)%3)
                box("right-panel",(12,y+.5,z+1.25),(.09,.958,2.455),mat,.007)
        # Complete the unseen elevations with calmer, non-emissive cladding.
        for col in range(24):
            box("rear-panel",(-11.5+col,7.055,z+1.25),(.958,.06,2.455),"vovol-rear")
        for col in range(14):
            box("left-panel",(-12.055,-6.5+col,z+1.25),(.06,.958,2.455),"vovol-rear")
    # Continuous structural grid avoids panels appearing to float.
    for row in range(7):
        for col in range(25):
            in_opening=(row==0 and 2<=col<=5) or (row==2 and (2<=col<=5 or 13<=col<=16)) or (row==4 and 13<=col<=16)
            if not in_opening:
                box("front-vertical-mullion",(-12+col,-7.06,.35+row*2.5+1.25),(.038,.05,2.5),"vovol-frame")
        for col in range(15):
            if not (row==2 and 2<=col<=5):
                box("side-vertical-mullion",(12.06,-7+col,.35+row*2.5+1.25),(.05,.038,2.5),"vovol-frame")
    for row in range(8):
        z=.35+row*2.5
        box("front-horizontal-mullion",(0,-7.06,z),(24,.05,.045),"vovol-frame")
        box("side-horizontal-mullion",(12.06,0,z),(.05,14,.045),"vovol-frame")

    display_bay("DISPLAY_FRONT_LEFT",False,-11,-6,5.35,suv=True)
    display_bay("DISPLAY_FRONT_CENTER",False,0,5,5.35,suv=True)
    display_bay("DISPLAY_FRONT_UPPER",False,0,5,10.35)
    display_bay("DISPLAY_SIDE",True,-6,-1,5.35)

    k.collection("LOBBY")
    box("lobby-floor",(-8.5,-5.5,.48),(5,3,.14),"vovol-warm")
    box("lobby-back",(-8.5,-4,.35+1.25),(5,.12,2.5),"vovol-warm")
    glass("entrance",False,-7.1,-11,-6,.52,2.2,4)
    for x in (-8.9,-8.1):
        box("door-handle",(x,-7.16,1.5),(.035,.06,.4),"vovol-chrome")
    box("lobby-counter",(-7.2,-5.1,1.1),(1.5,.65,1),"vovol-backing",.04)

    k.collection("BRANDING")
    label("VOVOL-front","VOVOL",(-9,-7.12,16.5),.88)
    label("VOVOL-side","VOVOL",(12.12,-3.5,16.5),1.05,side=True)
    label("VOVOL-entry","VOVOL",(-8.5,-7.13,2.53),.25)

    k.collection("BUILDING_DETAILS")
    for x in (-5,5):
        box("rooftop-hvac",(x,3,18.2),(2.6,1.8,.7),"vovol-chrome",.04)
        for i in range(6):
            box("hvac-louver",(x-1.08+i*.43,2.08,18.2),(.18,.035,.4),"vovol-frame")
    for x in (-6,6):
        box("rear-service-door",(x,7.1,1.6),(1.6,.07,2.5),"vovol-frame",.02)
        box("rear-door-panel",(x,7.15,1.6),(1.45,.025,2.3),"vovol-chrome")
    box("rear-vent",(0,7.12,3.6),(4,.1,1),"vovol-frame")
    for i in range(10):
        box("rear-vent-louver",(-1.8+i*.4,7.18,3.6),(.2,.05,.8),"vovol-chrome")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k.palette()
    if "logo" in k.M:
        bpy.data.materials.remove(k.M.pop("logo"))
    for image in list(bpy.data.images):
        if image.users==0:
            bpy.data.images.remove(image)
    for name,col,rough,metal in [
        ("vovol-frame",(.045,.055,.075),.45,.25),("vovol-roof",(.22,.27,.32),.7,.1),
        ("vovol-backing",(.28,.32,.37),.75,0),("vovol-chrome",(.65,.69,.73),.3,.7),
        ("vovol-warm",(.77,.70,.56),.7,0),("vovol-rear",(.61,.66,.72),.7,0),
        ("car-pearl",(.86,.86,.82),.25,.35),("car-silver",(.66,.69,.73),.25,.5),
        ("car-window",(.035,.085,.13),.16,.65),("car-tire",(.015,.02,.025),.85,0),
        ("car-red",(.6,.015,.015),.3,0),("studio",(.28,.36,.35),.9,0)
    ]:
        k.material(name,col,rough,metal)
    for i,c in enumerate([(.77,.81,.93),(.86,.87,.96),(.72,.78,.9)]):
        k.material("vovol-panel-"+str(i),c,.5,emission=.28)
    k.material("vovol-blue",(.008,.025,.65),.22,metal=.2,emission=.3)
    k.material("vovol-letter",(.95,.96,1),.4,emission=.5)
    mat=k.material("vovol-glass",(.62,.76,.8),.18)
    mat.diffuse_color=(.62,.76,.8,.1)
    mat.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value=.1
    mat.surface_render_method="DITHERED"
    build()
    labels=[o for o in bpy.context.scene.objects if o.type=="FONT"]
    assert len(labels)==3 and all(o.data.body=="VOVOL" for o in labels)
    bpy.ops.object.select_all(action="DESELECT")
    for o in labels:
        o.select_set(True)
        bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target="MESH")
    k.setup_stage()
    for i,loc in enumerate([(-8.5,-5.7,7.68),(2.5,-5.7,7.68),(2.5,-5.7,12.68),(10.5,-3.5,7.68)]):
        data=bpy.data.lights.new("LGT-display-"+str(i),"AREA")
        data.energy=100
        data.shape="DISK"
        data.size=2.2
        data.color=(1,.92,.82)
        light=bpy.data.objects.new(data.name,data)
        bpy.data.collections["STUDIO"].objects.link(light)
        light.location=loc
    draft="--draft" in sys.argv
    k.render(k.ASSET+("_draft" if draft else "_hero"),draft=draft)
    if not draft:
        k.export_asset()
        k.render(k.ASSET+"_rear",back=True,draft=True)
        # Additional dusk presentation matches the reference's luminous cladding.
        for i in range(3):
            k.M["vovol-panel-"+str(i)].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value=1.7
        k.M["vovol-blue"].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value=1.1
        bpy.context.scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value=.12
        for light in bpy.data.lights:
            if not light.name.startswith("LGT-display-"):
                light.energy*=.12
        k.render(k.ASSET+"_dusk",draft=False)


if __name__=="__main__":
    main()
