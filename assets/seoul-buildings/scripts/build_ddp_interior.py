"""Photo-inspired DDP interior: connected lobby, exhibition hall and ribbon stair atrium."""
import bpy, math, json, sys, importlib.util
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
sp=importlib.util.spec_from_file_location('kit',Path(__file__).with_name('build_assets.py'))
k=importlib.util.module_from_spec(sp);sp.loader.exec_module(k);k.ASSET='ddp_interior'
_collection=k.collection
def collection(name):
    c=bpy.data.collections.get(name)
    if c is None:return _collection(name)
    k.COL=c;return c
k.collection=collection
box=k.box

def ribbon(name,path,width,depth,mat):
    """Closed constant-width strip; path Z denotes the TOP surface."""
    verts=[]
    for i,p in enumerate(path):
        a=Vector(path[max(0,i-1)]);b=Vector(path[min(len(path)-1,i+1)])
        d=b-a;n=Vector((-d.y,d.x,0)).normalized()*width/2
        p=Vector(p)
        verts.extend([tuple(p-n),tuple(p+n),tuple(p-n-Vector((0,0,depth))),tuple(p+n-Vector((0,0,depth)))])
    faces=[(0,2,3,1)]
    for i in range(len(path)-1):
        a=i*4;b=a+4
        faces.extend([(a,b,b+1,a+1),(a+2,a+3,b+3,b+2),(a,a+2,b+2,b),(a+1,b+1,b+3,a+3)])
    q=4*(len(path)-1);faces.append((q,q+1,q+3,q+2))
    o=k.mesh(name,verts,faces,mat)
    return o

def offset(path,dist,dz=0):
    out=[]
    for i,p in enumerate(path):
        a=Vector(path[max(0,i-1)]);b=Vector(path[min(len(path)-1,i+1)]);d=b-a
        n=Vector((-d.y,d.x,0)).normalized()*dist
        out.append((p[0]+n.x,p[1]+n.y,p[2]+dz))
    return out

def strip(name,pts,width,mat,depth=.035):return ribbon(name,pts,width,depth,mat)

def materials():
    for n,c,r,m in [('white',(.85,.87,.86),.64,0),('ceiling',(.77,.79,.79),.8,0),
       ('stone',(.65,.68,.68),.57,0),('floor',(.70,.73,.73),.32,0),('seam',(.48,.53,.54),.7,0),
       ('wood',(.59,.36,.16),.56,0),('wood-edge',(.35,.23,.11),.63,0),
       ('metal',(.30,.36,.38),.3,.65),('black',(.025,.034,.04),.65,.15),
       ('sign',(.08,.15,.18),.7,0),('studio',(.68,.73,.74),.9,0)]:k.material(n,c,r,m)
    k.material('linear-light',(.92,.97,1),.35,emission=3)
    k.material('warm-light',(1,.83,.56),.4,emission=2)
    k.material('exit',(.10,.65,.35),.5,emission=.6)
    k.material('glass',(.57,.77,.82),.18,.12)
    mat=k.M['glass'];bs=mat.node_tree.nodes['Principled BSDF'];bs.inputs['Alpha'].default_value=.19
    mat.diffuse_color=(.57,.77,.82,.19);mat.surface_render_method='DITHERED'

def glazing(x,y0,y1,h,base=0):
    collection('GLAZING')
    box('curtain-glass',(x,(y0+y1)/2,base+h/2),(.065,y1-y0,h),'glass')
    for i in range(math.ceil((y1-y0)/2)+1):
        y=y0+(y1-y0)*i/math.ceil((y1-y0)/2)
        box('curtain-mullion',(x,y,base+h/2),(.13,.085,h),'metal')
    for z in (base,base+h*.34,base+h*.67,base+h):box('curtain-transom',(x,(y0+y1)/2,z),(.15,y1-y0,.10),'white')

def architecture():
    collection('FLOORS');k.rounded('foundation',0,0,46,34,1,-.38,.20,'stone',12)
    box('lobby-floor',(-8.5,-8.5,-.06),(29,17,.12),'floor')
    box('hall-floor',(-8.5,8.5,-.06),(29,17,.12),'white')
    box('atrium-floor',(14.5,0,-.06),(17,34,.12),'floor')
    # Fine expansion joints, kept out of the vast seamless exhibition floor.
    for x in range(-22,6,2):box('lobby-joint',(x,-8.5,.002),(.012,17,.004),'seam')
    for y in range(-16,1,2):box('lobby-joint',(-8.5,y,.002),(29,.012,.004),'seam')
    collection('OUTER_WALLS')
    box('rear-shell',(0,16.85,5.1),(46,.30,10.2),'white',.08)
    box('atrium-rear-upper',(14.5,16.85,11.7),(17,.30,3.0),'white',.08)
    box('lobby-west',(-22.85,-8.5,4.5),(.3,17,9),'white',.08)
    box('hall-west-header',(-22.85,8.5,6.3),(.50,17,3.0),'white',.06)
    for y,w in ((.55,1.1),(4.25,.70),(7.75,.70),(11.25,.70),(15.7,2.6)):
        box('hall-window-pier',(-22.85,y,2.4),(.50,w,4.8),'white',.025)
    # Front wall with a true four-metre entrance opening.
    box('front-left',(-14,-16.85,4.5),(18,.30,9),'white',.06)
    box('front-right',(11,-16.85,6.6),(24,.30,13.2),'white',.06)
    box('entrance-header',(-3,-16.85,6.4),(4,.30,5.2),'white')
    glazing(22.83,-16.5,16.5,12.6)
    # Hall side windows are individually slanted in plan, echoing the supplied hall.
    collection('HALL_WINDOWS')
    for y in (2.5,6,9.5,13):
        o=box('slanted-window',(-22.72,y,2.4),(.08,2.8,4.8),'glass');o.rotation_euler.y=-.09
        for dy in (-1.4,0,1.4):
            o=box('slanted-window-frame',(-22.72,y+dy,2.4),(.14,.09,4.8),'metal');o.rotation_euler.y=-.09
        box('window-lintel',(-22.93,y,4.85),(.20,2.95,.12),'white')
    collection('PARTITIONS')
    # Ground connections: 8m lobby-to-hall portal and 7m lobby-to-atrium portal.
    for x,w in ((-17.5,11),(-.5,7)):
        box('hall-divider',(x,.3,3.8),(w,.35,7.6),'white',.14)
    box('hall-portal-head',(-8,.3,6.4),(8,.35,2.4),'white',.14)
    box('atrium-hall-divider',(5.2,9,5.6),(.35,16,11.2),'white',.14)
    box('atrium-front-pier',(5.2,-13.4,5.5),(.40,6.8,11),'white',.14)
    box('atrium-portal-head',(5.2,-5.5,8.9),(.4,9,4.2),'white',.14)
    collection('MEZZANINE')
    path=[(-21,-1.9,4.2),(-16,-1.85,4.2),(-10,-1.6,4.2),(-3,-1.85,4.2),(3,-2,4.2),(7.3,-.8,4.2),(7.5,2,4.2),(7.5,7,4.2),(9.5,7,4.2)]
    ribbon('curving-bridge',path,2.7,.35,'stone')
    for s in (-1,1):ribbon('bridge-parapet',offset(path,s*1.30,1.08),.20,1.08,'white')
    # Three sculptural splayed concrete legs beneath the lobby bridge.
    collection('LOBBY_PIERS')
    for x in (-17,-7,2):
        a=Vector((x,-1.6,3.85));b=Vector((x+1.35,-.6,.04));d=a-b
        o=box('inclined-pier',tuple((a+b)/2),(1.05,.9,d.length),'stone',.15)
        o.rotation_euler=d.to_track_quat('Z','Y').to_euler()
    # Ceilings are removable together for the overview cutaway.
    collection('ROOF')
    box('lobby-ceiling',(-8.5,-8.5,9.05),(29,17,.22),'ceiling')
    box('hall-ceiling',(-8.5,8.5,7.9),(29,17,.20),'white')
    box('atrium-ceiling',(14.5,0,13.25),(17,34,.24),'white')
    collection('CEILING_LIGHTS')
    # Broad zigzag ribbons with softened direction changes.
    for i in range(6):
        x=-20+i*4.5
        pts=[(x,-16.6,8.92),(x+1.5,-12.5,8.92),(x+4.0,-9.5,8.92),(x+3.8,-9.1,8.92),(x+.6,-5.4,8.92),(x+.3,-4.9,8.92),(x+1.3,-.1,8.92)]
        strip('zigzag-light',pts,.36,'linear-light')
    collection('HALL_LIGHTS')
    for x in (-19,-14.5,-10,-5.5,-1):
        box('black-recess-track',(x,8.4,7.76),(.24,13.7,.04),'black')
        for y in (2.5,4.5,6.5,8.5,10.5,12.5,14.5):
            box('track-spot',(x,y,7.71),(.12,.16,.055),'linear-light')
    # Curved perimeter line on the exhibition ceiling.
    strip('hall-perimeter',[(-21.5,1.3,7.72),(-21.5,14.8,7.72),(-20.8,15.5,7.72),(3.3,15.5,7.72),(3.8,15,7.72),(3.8,1.3,7.72)],.06,'linear-light')
    collection('DETAILS')
    for x in (-18,-9,0):
        for y in (4,12):
            box('floor-service-hatch',(x,y,.006),(.43,.43,.012),'metal',.01)
    for y in (5,9,13):
        box('acoustic-panel',(4.98,y,2.4),(.04,3.5,3.8),'stone')
        for z in (1,1.7,2.4,3.1,3.8):box('acoustic-slot',(4.94,y,z),(.025,3.4,.014),'seam')
    collection('CEILING_FIXTURES')
    for x in (-18,-9,0):
        for y in (5,12):
            k.cylinder('ceiling-air-diffuser',(x,y,7.74),.18,.03,'stone',16)
            for r in (.07,.12):
                pts=[(x+r*math.cos(t*math.tau/24),y+r*math.sin(t*math.tau/24),7.717) for t in range(25)]
                strip('diffuser-ring',pts,.015,'seam',.01)

def stairs():
    # Two straight public stair flights connected by broad, curved landings.
    # Each flight: 28 rises of .15m, .5714m going, 2.50m tread width.
    collection('STAIRS')
    for flight in (0,1):
        x=9.5 if flight==0 else 18.5;direction=1 if flight==0 else -1
        y0=-9 if flight==0 else 7;z0=flight*4.2
        for i in range(28):
            y=y0+direction*(i+.5)*16/28;z=z0+(i+1)*.15
            box('oak-tread',(x,y,z-.075),(2.5,16/28+.005,.15),'wood',.012)
            box('tread-nosing',(x,y-direction*(8/28-.025),z+.004),(2.42,.045,.009),'wood-edge')
        path=[(x,y0+direction*i*16/28,z0+i*.15) for i in range(29)]
        ribbon('stair-understructure',path,2.55,.24,'white')
        collection('STAIR_PARAPETS')
        for side in (-1,1):
            ribbon('sculpted-rising-balustrade',offset(path,side*1.36,1.12),.22,1.36,'white')
            collection('STAIR_LIGHTS');ribbon('continuous-stair-led',offset(path,side*1.245,.18),.028,.045,'warm-light')
            collection('STAIR_PARAPETS')
        collection('STAIRS')
    rear=[(14+4.5*math.cos(math.pi-i*math.pi/48),7+4.5*math.sin(math.pi-i*math.pi/48),4.2) for i in range(49)]
    front=[(14+4.5*math.cos(-i*math.pi/48),-9+4.5*math.sin(-i*math.pi/48),8.4) for i in range(49)]
    for name,path in [('rear',rear),('front',front)]:
        # Oak finish sits 12mm above the adjacent concrete slab: avoid coplanar overlap.
        collection('STAIRS');ribbon(name+'-curved-landing',[(x,y,z+.012) for x,y,z in path],2.55,.262,'wood')
        collection('STAIR_PARAPETS')
        for side in (-1,1):
            edge=offset(path,side*1.36,1.12)
            if side==1:edge=edge[8:] if name=='rear' else edge[:-8]
            ribbon(name+'-curved-white-parapet',edge,.22,1.36,'white')
    # The omitted outer parapet arcs form real mezzanine/upper landing openings.
    collection('UPPER_GALLERY')
    box('upper-landing',(8.0,-9,8.27),(3.0,2.55,.26),'stone',.1)
    box('upper-end-parapet',(6.6,-9,8.95),(.20,2.55,1.1),'white',.08)
    for y in (-10.28,-7.72):box('upper-landing-side-rail',(8,y,8.95),(2.8,.20,1.1),'white',.08)
    # Slender floor-to-landing supports in the stair void.
    for y in (-10.8,8.7):k.cylinder('atrium-column',(14,y,2),.24,4,'white',24)

def furnishing():
    collection('FURNITURE')
    k.rounded('reception-desk',-17.4,-10.4,5.8,1.55,.55,0,1.05,'white',12)
    k.rounded('desk-top',-17.4,-10.4,5.85,1.60,.56,1.05,.065,'stone',12)
    box('reception-screen',(-17.6,-10.25,1.36),(.8,.12,.46),'black',.03)
    for y in (-6.8,-14.2):
        k.rounded('oak-bench',-18,y,4.3,.72,.3,.36,.14,'wood',12)
        for x in (-19.5,-16.5):box('bench-leg',(x,y,.19),(.12,.48,.38),'metal')
    collection('WAYFINDING')
    for body,loc,size in [('DDP',(-20.5,-16.65,5.9),1.1),('DESIGN  /  LOBBY',(-20.5,-16.64,5.3),.25),
         ('EXHIBITION  02',(-10,.08,5.55),.40),('ATRIUM  03',(6,-15.9,3),.43)]:
        collection('OUTER_SIGNAGE' if loc[1]<-16 else 'WAYFINDING')
        k.text('wayfinding',body,loc,size,'sign')
    collection('WAYFINDING')
    # Freestanding information totems stay outside circulation routes.
    for x,y,body in [(-13,-7,'01  LOBBY'),(-19,4,'02  HALL'),(20.8,-11,'03  ATRIUM')]:
        box('totem',(x,y,1.0),(.62,.20,2),'sign',.05)
        box('totem-screen',(x,y-.112,1.40),(.49,.018,.62),'glass',.02)
        k.text('totem-label',body,(x-.24,y-.125,.89),.075,'white')
    for x,y in [(-3,-16.61),(-8,.05)]:
        collection('OUTER_SIGNAGE' if y<-16 else 'WAYFINDING')
        box('exit-sign',(x,y,3.55),(.65,.07,.27),'exit',.02)
        k.text('exit-text','EXIT',(x-.25,y-.05,3.48),.15,'white')

def lighting():
    k.setup_stage();sc=bpy.context.scene
    for o in k.COL.objects:
        if o.type=='LIGHT':o.hide_render=True
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.5
    for x,y,z,energy,size in [(-15,-11,8.6,1900,7),(-5,-9,8.6,1900,7),(-15,8,7.4,2300,8),(-4,8,7.4,2300,8),(14,0,12.8,2600,9),(14,10,12.8,1800,6)]:
        d=bpy.data.lights.new('DDP-softlight','AREA');d.energy=energy;d.shape='DISK';d.size=size
        o=bpy.data.objects.new('DDP-softlight',d);k.COL.objects.link(o);o.location=(x,y,z)
    # Daylight through the tall curtain wall, not a luminous fake wall surface.
    d=bpy.data.lights.new('DDP-window-fill','AREA');d.energy=3300;d.shape='RECTANGLE';d.size=24;d.size_y=11
    o=bpy.data.objects.new('DDP-window-fill',d);k.COL.objects.link(o);o.location=(22,0,7);o.rotation_euler=(Vector((10,0,4))-o.location).to_track_quat('-Z','Y').to_euler()
    sc.render.resolution_x=1400;sc.render.resolution_y=1000;sc.cycles.max_bounces=6

def camera(mode='lobby'):
    sc=bpy.context.scene;cam=sc.camera;cam.data.type='PERSP';cam.data.lens=20
    for c in bpy.data.collections:
        if c.name in ('ROOF','OUTER_WALLS','CEILING_LIGHTS','HALL_LIGHTS','CEILING_FIXTURES','OUTER_SIGNAGE'):c.hide_render=mode=='overview'
    if mode=='lobby':pos=(-17,-14,2.05);target=(-1,-1.5,4.1);cam.data.lens=18
    elif mode=='hall':pos=(2,3,1.75);target=(-15,11,3.0);cam.data.lens=18
    elif mode=='atrium':pos=(20.6,13.3,11.8);target=(13,-3,4);cam.data.lens=18
    else:pos=(53,-64,62);target=(0,0,3);cam.data.type='ORTHO';cam.data.ortho_scale=65
    cam.location=pos;cam.rotation_euler=(Vector(target)-cam.location).to_track_quat('-Z','Y').to_euler()

def navigation():
    # Y-up companion coordinates. Real floor plan/dimensions are not claimed.
    data={'coordinate_system':'GLB Y-up, meters','spawn':[-3,0,15.5],
      'zones':[{'id':'lobby','bounds_xz':[-22,5,0,16.5]},{'id':'hall','bounds_xz':[-22,5,-16.5,0]},{'id':'atrium','bounds_xz':[5.5,22.5,-16.5,16.5]}],
      'floor_heights':[0,4.2,8.4],
      'ground_waypoints':[[-3,0,15.5],[-8,0,8],[-8,0,-5],[-8,0,8],[9.5,0,9.4]],
      'mezzanine_waypoints':[[-21,4.2,1.9],[-16,4.2,1.85],[-10,4.2,1.6],[-3,4.2,1.85],[3,4.2,2],[7.3,4.2,.8],[7.5,4.2,-2],[7.5,4.2,-7],[9.5,4.2,-7]],
      'stairs':[{'start':[9.5,0,9],'end':[9.5,4.2,-7],'steps':28,'rise':.15,'going':16/28,'width':2.5},
                {'start':[18.5,4.2,-7],'end':[18.5,8.4,9],'steps':28,'rise':.15,'going':16/28,'width':2.5}],
      'collision_groups':['FLOORS','PARTITIONS','OUTER_WALLS','MEZZANINE','LOBBY_PIERS','STAIRS','STAIR_PARAPETS','UPPER_GALLERY'],
      'notes':['Inferred connected layout based on three photos; not a surveyed DDP plan.','Use static mesh colliders for architecture and ramp colliders for stairs; bake navigation in the target engine.','GLB light strips are emissive surfaces. Engine lights and bloom must be configured separately.']}
    (ROOT/'exports/ddp_interior.navigation.json').write_text(json.dumps(data,indent=2),encoding='utf-8')

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True);materials();architecture();stairs();furnishing();lighting()
    k.frame_camera=lambda back=False:camera('lobby')
    sc=bpy.context.scene;draft='--draft' in sys.argv
    requested_views=next((a.split('=',1)[1].split(',') for a in sys.argv if a.startswith('--views=')),None)
    if '--export-only' not in sys.argv and '--overview-only' not in sys.argv and not requested_views:
        camera('lobby');sc.cycles.samples=12 if draft else 32;sc.render.resolution_percentage=55 if draft else 100
        sc.render.filepath=str(ROOT/'renders'/f'ddp_interior_{"draft" if draft else "hero"}.png');bpy.ops.render.render(write_still=True)
    if draft:return
    k.export_asset();navigation()
    p=ROOT/'exports/ddp_interior.json';meta=json.loads(p.read_text());meta['notes']=['Connected lobby, exhibition hall and two-flight sculptural stair atrium.','Photo-inspired game interpretation; inferred layout and dimensions.','Separate emission groups; no baked navmesh or engine physics.'];p.write_text(json.dumps(meta,indent=2),encoding='utf-8')
    if '--export-only' not in sys.argv:
        for mode in (requested_views or (('overview','hall') if '--overview-only' in sys.argv else ('overview','hall','atrium'))):
            camera(mode);sc.cycles.samples=24;sc.render.resolution_percentage=80
            suffix='hero' if mode=='lobby' else mode
            sc.render.filepath=str(ROOT/'renders'/f'ddp_interior_{suffix}.png');bpy.ops.render.render(write_still=True)
    print('DDP_INTERIOR_COMPLETE',json.dumps(meta),flush=True)
if __name__=='__main__':main()
