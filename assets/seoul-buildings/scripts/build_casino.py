"""Crimson Casino: authored neon facade and decorative entrance, no photo texture."""
import bpy
import math
import sys
import importlib.util
from pathlib import Path
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('kit',Path(__file__).with_name("build_assets.py"))
k=importlib.util.module_from_spec(spec)
spec.loader.exec_module(k)
k.ASSET='crimson_casino'
box,beam,mesh,cylinder=k.box,k.beam,k.mesh,k.cylinder


def label(name,body,loc,size,mat='casino-gold',side=False):
    o=k.text(name,body,loc,size,mat,rotation=(math.pi/2,0,math.pi/2 if side else 0))
    o.data.font=bpy.data.fonts.get('Georgia-Bold') or bpy.data.fonts.load('C:/Windows/Fonts/georgiab.ttf')
    o.data.extrude=.025
    return o


def bulb(loc,r=.055):
    # Shared low-poly bulb mesh, independently editable instances in the BLEND.
    if 'casino-bulb-geometry' not in bpy.data.meshes:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1)
        o=bpy.context.object
        o.data.name='casino-bulb-geometry'
        o.data.materials.append(k.M['casino-bulb'])
        k.link(o,'marquee-bulb')
    else:
        o=bpy.data.objects.new('GEO-marquee-bulb',bpy.data.meshes['casino-bulb-geometry'])
        k.COL.objects.link(o)
    o.location=loc
    o.scale=(r,r,r)
    return o


def glass(name,side,plane,a,b,z,h,count):
    for i in range(count):
        lo,hi=a+(b-a)*i/count,a+(b-a)*(i+1)/count
        pts=([(lo,plane,z),(hi,plane,z),(hi,plane,z+h),(lo,plane,z+h)] if not side else
             [(plane,lo,z),(plane,hi,z),(plane,hi,z+h),(plane,lo,z+h)])
        mesh(name+'-glass',pts,[(0,1,2,3)],'casino-glass')
    for i in range(count+1):
        t=a+(b-a)*i/count
        box(name+'-mullion',(t,plane-.025,z+h/2) if not side else (plane+.025,t,z+h/2),(.065,.065,h),'casino-gold')
    for zz in (z,z+h):
        box(name+'-rail',((a+b)/2,plane,zz) if not side else (plane,(a+b)/2,zz),(b-a,.065,.07) if not side else (.065,b-a,.07),'casino-gold')


def diamond(name,x,y,z,size,side=False):
    pts=[(x,y,z+size),(x+size*.65,y,z),(x,y,z-size),(x-size*.65,y,z)]
    if side:
        pts=[(x,y,z+size),(x,y+size*.65,z),(x,y,z-size),(x,y-size*.65,z)]
    mesh(name,pts,[(0,1,2,3)],'casino-gold-light')


def slot_prop(x,y):
    box('decorative-machine-base',(x,y,.68),(.64,.58,1.1),'casino-black',.045)
    box('decorative-machine-head',(x,y+.08,1.65),(.66,.47,1.03),'casino-gold',.06)
    box('decorative-machine-screen',(x,y-.165,1.67),(.51,.025,.68),'casino-teal-light',.025)
    for dx in (-.16,0,.16):
        diamond('screen-symbol',x+dx,y-.183,1.68,.085)
    box('decorative-machine-console',(x,y-.26,1.1),(.64,.25,.1),'casino-red',.03)
    cylinder('machine-stool-base',(x,y-.88,.15),.24,.07,'casino-gold',16)
    cylinder('machine-stool-stem',(x,y-.88,.43),.045,.55,'casino-gold',12)
    cylinder('machine-stool-seat',(x,y-.88,.72),.25,.1,'casino-velvet',16)


def build():
    k.collection('SITE')
    k.rounded('casino-plinth',0,0,26,21,.5,-.42,.42,'paving')
    k.rounded('stone-entry-plaza',0,-2.5,23.5,14,.3,.025,.14,'casino-stone')
    for x in range(-11,12,2):
        box('paving-inlay',(x,-8.8,.17),(.025,3,.012),'casino-gold')
    for y in (-9.8,-8.3):
        box('paving-inlay',(0,y,.17),(22,.025,.012),'casino-gold')
    for x in (-11.5,11.5):
        k.planter(x,-6,1.2,4)
    for x in (-5,5):
        for y in (-8.5,-7.4):
            cylinder('queue-stanchion',(x,y,.67),.035,1,'casino-gold',12)
            cylinder('queue-base',(x,y,.2),.18,.055,'casino-black',16)
        beam('velvet-rope',(x,-8.5,1.05),(x,-7.95,.93),.035,'casino-velvet')
        beam('velvet-rope',(x,-7.95,.93),(x,-7.4,1.05),.035,'casino-velvet')

    k.collection('BUILDING')
    box('rear-mass',(0,3.6,4.7),(20,5.3,9.4),'casino-black',.05)
    box('left-wall',(-9.8,-2.6,4.7),(.4,7.2,9.4),'casino-red-dark')
    box('roof-slab',(0,0,9.35),(20.4,13,.25),'casino-black',.04)
    box('roof-inset',(0,.1,9.5),(19.4,11.8,.08),'casino-roof')
    box('ground-floor',(0,-2.5,.25),(19.5,7.3,.16),'casino-stone')
    # Broad rounded marquee wraps around both visible elevations.
    k.rounded('red-marquee',0,-.2,20.7,13.4,.65,4.05,5.05,'casino-red')
    k.rounded('gold-marquee-cap',0,-.2,20.85,13.55,.67,9.10,.13,'casino-gold')
    k.rounded('lower-gold-belt',0,-.2,20.86,13.56,.67,4.02,.16,'casino-gold')
    # Projecting lower canopy has three stepped layers and a luminous soffit.
    for w,d,z in [(21.7,4.15,3.86),(21.1,3.8,3.7),(20.5,3.45,3.55)]:
        k.rounded('stepped-entry-canopy',0,-6,w,d,.65,z,.14,'casino-gold' if z!=3.7 else 'casino-red')
    k.rounded('canopy-soffit',0,-6,20.2,3.25,.55,3.49,.06,'casino-black')
    for x in (-8,-4.3,4.3,8):
        box('gold-entry-pier',(x,-5.7,1.9),(.65,.9,3.35),'casino-gold',.04)
        for z in (.4,1.2,2,2.8):
            box('black-pier-band',(x,-5.7,z),(.68,.93,.24),'casino-black',.025)

    k.collection('NEON')
    for i in range(16):
        z=4.3+i*.29
        box('red-front-neon',(0,-6.94,z),(19.3,.035,.035),'casino-neon')
        box('red-right-neon',(10.39,-.2,z),(.035,12,.035),'casino-neon')
    for x in (-10.03,10.03):
        for j in range(19):
            bulb((x,-6.74,4.12+j*.27),.065)
    for j in range(60):
        x=-10+j*20/59
        bulb((x,-8,3.91),.06)
        bulb((x,-6.97,9.22),.06)
    for j in range(38):
        y=-6.3+j*12.1/37
        bulb((10.45,y,9.22),.055)
        bulb((10.45,y,4.1),.055)
    for j in range(34):
        x=-9.6+j*19.2/33
        for y in (-7.2,-6.3,-5.4):
            bulb((x,y,3.43),.045)

    k.collection('MARQUEE_DETAILS')
    for x in (-6.9,6.9):
        box('teal-marquee-frame',(x,-7.04,4.76),(5.15,.19,.98),'casino-gold',.1)
        box('teal-marquee-inset',(x,-7.15,4.76),(4.88,.045,.73),'casino-teal',.07)
        for dx in (-1.8,-.9,0,.9,1.8):
            diamond('marquee-diamond',x+dx,-7.185,4.76,.24)
        for j in range(13):
            for z in (4.32,5.2):
                bulb((x-2.4+j*.4,-7.17,z),.045)
    box('right-teal-frame',(10.45,1.8,4.8),(.18,6.5,.95),'casino-gold',.08)
    box('right-teal-inset',(10.55,1.8,4.8),(.04,6.2,.7),'casino-teal')
    for y in (-.6,.6,1.8,3,4.2):
        diamond('side-marquee-diamond',10.58,y,4.8,.23,side=True)

    k.collection('BRANDING')
    sign=label('casino-main-sign','CASINO',(0,-7.04,7.35),3.5,'casino-letter-gold')
    label('casino-side-sign','CASINO',(10.46,-.2,7.35),2.3,'casino-gold-light',side=True)
    label('entry-label','WELCOME',(0,-6.15,3.1),.32,'casino-gold-light')
    # Bulbs lie on the actual letter faces, found by ray casting the converted font.
    bpy.ops.object.select_all(action='DESELECT')
    sign.select_set(True)
    bpy.context.view_layer.objects.active=sign
    bpy.ops.object.convert(target='MESH')
    bpy.context.view_layer.update()
    inv=sign.matrix_world.inverted()
    direction=inv.to_3x3()@Vector((0,1,0))
    for i in range(86):
        x=-7.7+i*.18
        for j in range(15):
            z=6.1+j*.18
            origin=inv@Vector((x,-8,z))
            hit,p,normal,index=sign.ray_cast(origin,direction)
            if hit:
                world=sign.matrix_world@p
                bulb((world.x,world.y-.045,world.z),.027)

    k.collection('GLAZING')
    glass('front-lobby',False,-6.05,-9.5,9.5,.35,3.05,10)
    glass('right-lobby',True,9.9,-6,1,.35,3.05,5)
    for x in (-1.1,1.1):
        box('entry-handle',(x,-6.14,1.65),(.035,.06,.5),'casino-gold')
    box('entry-mat',(0,-6.7,.2),(4,1.2,.03),'casino-velvet')

    k.collection('INTERIOR')
    box('lobby-back-wall',(0,.7,1.9),(19.5,.15,3.4),'casino-black')
    box('lobby-carpet',(0,-2.4,.35),(18,5.8,.025),'casino-velvet')
    for x in (-7,-5.8,-2.4,-1.2,1.2,2.4,5.8,7):
        slot_prop(x,-.2)
    box('welcome-desk',(0,-3.1,.98),(2.5,.75,1.2),'casino-gold',.08)
    box('welcome-desk-front',(0,-3.5,.95),(2.25,.035,.75),'casino-teal')

    k.collection('BUILDING_DETAILS')
    for x in (-5,5):
        box('roof-hvac',(x,3,9.94),(2.5,1.9,.75),'casino-roof',.045)
        for j in range(6):
            box('roof-vent',(x-1+j*.4,2.025,9.94),(.17,.025,.45),'casino-black')
    for x in (-6,6):
        box('rear-service-door',(x,6.3,1.6),(1.6,.08,2.8),'casino-gold')
        box('rear-door-panel',(x,6.35,1.6),(1.45,.035,2.65),'casino-black')
    for x in (-8,-4,0,4,8):
        box('rear-wall-rib',(x,6.3,5),(.08,.06,8.6),'casino-red-dark')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k.palette()
    if 'logo' in k.M:
        bpy.data.materials.remove(k.M.pop('logo'))
    for image in list(bpy.data.images):
        if image.users==0:
            bpy.data.images.remove(image)
    for name,c,rough,metal in [
        ('casino-red',(.48,.008,.018),.3,.3),('casino-red-dark',(.19,.009,.015),.55,.15),
        ('casino-gold',(.63,.35,.07),.32,.7),('casino-black',(.025,.027,.033),.45,.2),
        ('casino-roof',(.13,.15,.18),.7,.25),('casino-stone',(.33,.27,.2),.8,0),
        ('casino-teal',(.006,.22,.24),.35,.3),('casino-velvet',(.15,.007,.024),.95,0),
        ('studio',(.28,.36,.35),.9,0)
    ]:
        k.material(name,c,rough,metal)
    k.material('casino-neon',(1,.006,.015),.3,emission=2)
    k.material('casino-bulb',(1,.68,.2),.35,emission=3)
    k.material('casino-gold-light',(.96,.7,.16),.3,metal=.3,emission=.3)
    k.material('casino-letter-gold',(.8,.45,.05),.32,metal=.45,emission=.08)
    k.material('casino-teal-light',(.01,.55,.6),.4,emission=.6)
    mat=k.material('casino-glass',(.18,.24,.24),.21)
    mat.diffuse_color=(.18,.24,.24,.18)
    mat.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.18
    mat.surface_render_method='DITHERED'
    build()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type=='FONT':
            o.select_set(True)
            bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH')
    k.setup_stage()
    # Bulb meshes are numerous: disable emitter importance sampling for these tiny
    # decorative surfaces; studio area lights provide the actual entrance lighting.
    for name in ('casino-neon','casino-bulb'):
        k.M[name].cycles.emission_sampling='NONE'
    for i,x in enumerate((-6,0,6)):
        data=bpy.data.lights.new('LGT-marquee-'+str(i),'AREA')
        data.energy=180
        data.color=(1,.57,.19)
        data.size=3
        o=bpy.data.objects.new(data.name,data)
        bpy.data.collections['STUDIO'].objects.link(o)
        o.location=(x,-6,3.35)
    draft='--draft' in sys.argv
    k.render(k.ASSET+('_draft' if draft else '_hero'),draft=draft)
    if not draft:
        k.export_asset()
        k.render(k.ASSET+'_rear',back=True,draft=True)
        bpy.context.scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.08
        for light in bpy.data.lights:
            if not light.name.startswith('LGT-marquee-'):
                light.energy*=.09
        k.render(k.ASSET+'_night')


if __name__=='__main__':
    main()
