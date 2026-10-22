"""Seodaemun prison interior: two-floor corridor, cells, operable hinge meshes."""
import bpy,bmesh,math,random,json,sys,importlib.util
from pathlib import Path
from mathutils import Vector,Matrix
ROOT=Path(__file__).resolve().parents[1]
sp=importlib.util.spec_from_file_location('kit',Path(__file__).with_name('build_assets.py'))
k=importlib.util.module_from_spec(sp);sp.loader.exec_module(k);k.ASSET='seodaemun_prison_interior'
_new_collection=k.collection
def reuse_collection(name):
    c=bpy.data.collections.get(name)
    if c is None:return _new_collection(name)
    k.COL=c
    return c
k.collection=reuse_collection
box=k.box;DOORS=[];COLLIDERS=[];ROOMS=[]
random.seed(420)

def cube(name,loc,dims,mat,edge=0,collide=False):
    o=box(name,loc,dims,mat,edge)
    if collide:
        x,y,z=loc;w,d,h=dims;COLLIDERS.append({'name':name,'center':[x,z,-y],'size':[w,h,d]})
    return o

def tube(name,pts,r,mat):
    d=bpy.data.curves.new(name,'CURVE');d.dimensions='3D';d.bevel_depth=r;d.bevel_resolution=1
    s=d.splines.new('POLY');s.points.add(len(pts)-1)
    for p,co in zip(s.points,pts):p.co=(*co,1)
    o=bpy.data.objects.new('GEO-'+name,d);k.COL.objects.link(o);d.materials.append(k.M[mat]);return o

def materials():
    for n,c,r,m in [('plaster',(.64,.59,.46),.95,0),('floor',(.34,.27,.18),.9,0),
       ('wood',(.28,.115,.045),.85,0),('door',(.25,.28,.20),.83,0),('door-edge',(.16,.19,.14),.8,0),
       ('iron',(.07,.075,.065),.58,.5),('metal',(.26,.27,.22),.45,.6),('base',(.12,.14,.12),.95,0),
       ('glass',(.21,.37,.40),.3,.2),('white',(.78,.73,.59),.8,0),('mat',(.43,.34,.18),.95,0),
       ('roof',(.13,.10,.065),.9,0),('studio',(.28,.36,.35),.9,0)]:k.material(n,c,r,m)
    k.material('lamp',(.95,.72,.39),.6,emission=2)
    for name,base in [('plaster',(.73,.70,.61)),('floor',(.49,.42,.32)),('wood',(.48,.29,.14))]:
        size=256;im=bpy.data.images.new('Authored '+name,width=size,height=size);pix=[];rng=random.Random(name)
        for y in range(size):
            for x in range(size):
                n=rng.uniform(-.018,.018)+.018*math.sin(x*.09)*math.sin(y*.055)
                if name=='wood':n+=.045*math.sin(x*.39+.4*math.sin(y*.06))+.025*math.sin(x*1.3+y*.005)
                if name=='floor' and (x%64<1 or y%64<1):n-=.045
                pix.extend([max(.03,min(.98,c+n)) for c in base]+[1])
        im.pixels.foreach_set(pix);im.pack();m=k.M[name];tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im
        m.node_tree.links.new(tex.outputs['Color'],m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])

def join_door(name,hinge,angle,kind,room):
    objects=list(k.COL.objects);bpy.ops.object.select_all(action='DESELECT')
    # Convert curved handles before joining; meshes retain multiple materials.
    for o in objects:o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH');bpy.ops.object.join();o=bpy.context.object
    bpy.context.scene.cursor.location=hinge;bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    o.name=name;o.rotation_euler.z=angle
    DOORS.append({'id':name,'hinge':[hinge[0],hinge[2],-hinge[1]],'axis':[0,1,0],
       'closed_angle':0,'open_angle':angle if angle else (math.radians(80) if hinge[0]<0 else -math.radians(80)),
       'initial_angle':angle,'kind':kind,'room':room,'object':o})

def cell_door(side,y,z,num,opened=False):
    x=side*2.52;hinge=(x,y-.60,z);k.collection('DOOR_'+num)
    # Door lies in YZ and has a real barred vision opening.
    for yy in (y-.54,y+.54):box('door-stile',(x,yy,z+1.12),(.12,.12,2.24),'door',.012)
    box('door-lower-panel',(x,y,z+.67),(.10,.97,1.30),'door',.012)
    box('door-upper-panel',(x,y,z+2.05),(.10,.97,.38),'door',.012)
    for yy in (y-.44,y+.44):box('vision-side',(x,yy,z+1.59),(.10,.10,.52),'door-edge')
    for zz in (z+1.33,z+1.84):box('vision-frame',(x,y,zz),(.14,.98,.07),'door-edge')
    for yy in (y-.30,y-.10,y+.10,y+.30):box('vision-bars',(x,yy,z+1.59),(.055,.026,.48),'iron')
    for zz in (.20,.82,1.99):box('iron-door-strap',(x-side*.073,y,z+zz),(.025,1.04,.07),'iron')
    box('lock-case',(x-side*.12,y+.34,z+.98),(.15,.16,.22),'iron',.018)
    for zz in (.30,1.95):k.cylinder('hinge-pin',(x,y-.60,z+zz),.045,.21,'metal',12)
    angle=math.radians(80)*(-side) if opened else 0
    join_door('DOOR_CELL_'+num,hinge,angle,'cell',num)
    DOORS[-1]['open_angle']=math.radians(80)*(-side)

def rail(name,x1,y1,x2,y2,z):
    length=math.hypot(x2-x1,y2-y1);n=max(1,math.ceil(length/.34))
    for i in range(n+1):
        t=i/n;x=x1+(x2-x1)*t;y=y1+(y2-y1)*t
        tube(name+'-baluster',[(x,y,z),(x,y,z+1.02)],.023,'iron')
    for h in (.13,.56,1.04):tube(name+'-rail',[(x1,y1,z+h),(x2,y2,z+h)],.035 if h<1 else .047,'iron')
    COLLIDERS.append({'name':name,'center':[(x1+x2)/2,z+.53,-(y1+y2)/2],
                      'size':[max(.10,abs(x2-x1)),1.06,max(.10,abs(y2-y1))]})

def architecture():
    k.collection('FLOORS')
    cube('ground-floor',(0,0,-.16),(13.4,40,.32),'floor',.02,True)
    for side in (-1,1):cube('upper-cell-floor',(side*4.5,0,3.42),(4.3,28,.20),'floor',0,True)
    k.collection('CELL_WALLS')
    for level in (0,1):
        z=level*3.6
        for side in (-1,1):
            for i in range(7):
                y=-12+i*4;num=f'{level+1}{"L" if side<0 else "R"}{i+1:02d}'
                # Structural facade pieces frame a 1.3m clear opening, not a texture-only doorway.
                for yy in (y-1.35,y+1.35):cube('corridor-wall',(side*2.64,yy,z+1.7),(.28,1.30,3.4),'plaster',0,True)
                cube('door-lintel',(side*2.64,y,z+2.9),(.28,1.4,1.0),'plaster',0,True)
                for yy in (y-.69,y+.69):cube('door-surround',(side*2.46,yy,z+1.16),(.18,.10,2.32),'door-edge',.01)
                cube('door-frame-head',(side*2.46,y,z+2.34),(.18,1.48,.13),'door-edge',.01)
                for yy in (y-1.35,y+1.35):cube('dark-wall-plinth',(side*2.465,yy,z+.24),(.07,1.3,.48),'base')
                cube('cell-vent',(side*2.485,y+1.2,z+2.9),(.025,.38,.28),'base')
                cube('number-plate',(side*2.43,y-.98,z+1.65),(.05,.32,.22),'iron',.01)
                o=k.text('cell-number',str(i+1+level*14+(7 if side>0 else 0)),(side*2.395,y-.98,z+1.65),.12,'white',rotation=(math.pi/2,0,-side*math.pi/2))
                k.collection('CELL_INTERIORS')
                cube('sleeping-mat',(side*4.7,y+.5,z+.045),(2.2,1.45,.09),'mat',.03)
                for j in range(8):cube('mat-weave',(side*4.7,y-.13+j*.18,z+.093),(2.15,.018,.008),'wood')
                cube('cell-shelf',(side*5.92,y+1.48,z+1.06),(.7,.5,.10),'wood',.015)
                k.collection('CELL_WALLS')
                # One partition at each boundary, shared by adjacent cells.
                cube('cell-partition',(side*4.56,y-2,z+1.7),(3.8,.18,3.4),'plaster',0,True)
                ROOMS.append({'id':num,'floor':level,'center':[side*4.4,z,-y],
                              'door_center':[side*2.52,z,-y],'initially_open':i in (0,3)})
                cell_door(side,y,z,num,opened=i in (0,3));k.collection('CELL_WALLS')
            cube('last-cell-partition',(side*4.56,14,z+1.7),(3.8,.18,3.4),'plaster',0,True)
    k.collection('OUTER_WALLS')
    for side in (-1,1):
        # Exterior walls are split around actual small barred cell windows.
        for level in (0,1):
            z=level*3.6
            for i in range(7):
                y=-12+i*4
                for zz,hh in [(z+1.02,2.04),(z+3.13,.54)]:cube('outer-wall-band',(side*6.55,y,zz),(.24,4,hh),'plaster',0,True)
                for yy in (y-1.3,y+1.3):cube('outer-window-pier',(side*6.55,yy,z+2.45),(.24,1.4,.82),'plaster',0,True)
                for yy in (y-.50,y-.25,y,y+.25,y+.50):cube('cell-window-bar',(side*6.55,yy,z+2.44),(.035,.026,.82),'iron')
        cube('lobby-side-wall',(side*6.55,-17,3.5),(.24,6,7),'plaster',0,True)
        cube('stair-end-side-wall',(side*6.55,17,3.5),(.24,6,7),'plaster',0,True)
    # Rear wall with a clear tall opening and arched window outline above.
    for side in (-1,1):cube('rear-wall',(side*4.2,20,3.5),(5,.25,7),'plaster',0,True)
    cube('rear-window-header',(0,20,6.7),(3.4,.25,.6),'plaster')
    for x in (-1.6,0,1.6):tube('rear-window-mullion',[(x,20,3.5),(x,20,6.1)],.04,'metal')
    tube('rear-arched-window',[(1.6*math.cos(i*math.pi/24),20,5.5+1.6*math.sin(i*math.pi/24)) for i in range(25)],.06,'metal')
    k.collection('WALKWAYS')
    for side in (-1,1):
        cube('upper-gallery',(side*1.85,0,3.49),(1.30,28,.22),'wood',.01,True)
        for y in range(-14,15,2):cube('gallery-underside-joist',(side*1.85,y,3.29),(1.4,.13,.23),'iron')
    for y in (-14.8,15.1):cube('upper-crosswalk',(0,y,3.49),(5,1.6,.22),'wood',.02,True)
    k.collection('RAILINGS')
    for side in (-1,1):rail('gallery-edge',side*1.18,-14,side*1.18,14,3.6)
    rail('front-crosswalk',-2.45,-15.58,2.45,-15.58,3.6)
    rail('front-void-edge',-1.18,-14,1.18,-14,3.6)
    rail('rear-crosswalk',-2.45,15.88,2.45,15.88,3.6)
    rail('rear-void-left',-1.18,14.30,-.84,14.30,3.6)
    rail('rear-void-right',.84,14.30,1.18,14.30,3.6)
    k.collection('STAIRS')
    # 24 steps at 0.15m rise, 0.30m going: actual height agreement with the gallery.
    for i in range(24):cube('central-stair-step',(0,7.25+i*.3,(i+1)*.075),(1.6,.31,(i+1)*.15),'wood',.008)
    for side in (-1,1):
        tube('stair-stringer',[(side*.79,7.1,.03),(side*.79,14.35,3.6)],.09,'iron')
        tube('stair-handrail',[(side*.82,7.1,.95),(side*.82,14.35,4.55)],.045,'iron')
        for i in range(13):
            t=i/12;tube('stair-baluster',[(side*.82,7.1+7.25*t,3.6*t),(side*.82,7.1+7.25*t,3.6*t+.95)],.025,'iron')

def roof():
    k.collection('ROOF')
    for side in (-1,1):
        vs=[(side*6.8,-20,7.1),(side*.60,-20,9.7),(side*.60,20,9.7),(side*6.8,20,7.1)]
        o=k.mesh('timber-roof-panel',vs,[(0,1,2,3)],'wood');mod=o.modifiers.new('Roof thickness','SOLIDIFY');mod.thickness=.18
    k.collection('TRUSSES')
    for y in range(-18,20,4):
        for side in (-1,1):
            k.beam('principal-rafter',(side*6.5,y,7.05),(0,y,9.9),.12,'wood')
            k.beam('truss-diagonal',(side*4.6,y,7.15),(side*.65,y,9.5),.075,'wood')
        cube('truss-tie',(0,y,7.18),(13.2,.18,.24),'wood')
        cube('king-post',(0,y,8.5),(.15,.17,2.65),'wood')
        k.beam('horizontal-collar',(-2.7,y,8.8),(2.7,y,8.8),.075,'wood')
    for x in (-5,-3,3,5):
        z=9.95-abs(x)*2.85/6.5;cube('roof-purlin',(x,0,z),(.13,40,.15),'wood')
    k.collection('SKYLIGHTS')
    for y in range(-19,20,2):
        cube('ridge-skylight',(0,y,9.82),(1.10,1.88,.035),'glass')
        cube('skylight-frame',(0,y+.97,9.84),(1.25,.055,.10),'metal')
    k.collection('FIXTURES')
    for y in (-16,-10,-4,2,8,14):
        tube('pendant-cable',[(0,y,8.6),(0,y,6.55)],.012,'iron')
        k.cylinder('enamel-shade',(0,y,6.42),.27,.22,'metal',24,radius2=.10)
        k.cylinder('pendant-glow',(0,y,6.30),.20,.025,'lamp',24)

def exhibit():
    k.collection('EXHIBIT')
    # Three narrow historic wooden compartments, without people or graphic content.
    x0=-5.7;y=-17.5
    cube('wooden-exhibit-base',(-4.25,y,.12),(3.1,1.15,.24),'wood',.03,True)
    cube('wooden-exhibit-back',(-4.25,y+.52,1.28),(3.1,.12,2.32),'wood',.02,True)
    cube('wooden-exhibit-top',(-4.25,y,2.5),(3.15,1.15,.18),'wood',.03)
    for i in range(4):cube('compartment-divider',(x0+i*.96,y,1.3),(.12,1.08,2.4),'wood',.02,True)
    for i in range(3):
        x=x0+i*.96+.06;front=y-.59;k.collection('DOOR_EXHIBIT_'+str(i))
        for dx in (.05,.83):box('exhibit-door-stile',(x+dx,front,1.28),(.10,.10,2.28),'wood',.015)
        box('exhibit-lower-panel',(x+.44,front,.73),(.69,.085,1.15),'wood',.01)
        box('exhibit-upper-panel',(x+.44,front,2.13),(.69,.085,.55),'wood',.01)
        for dx in (.19,.69):box('exhibit-vision-side',(x+dx,front,1.58),(.17,.085,.55),'wood')
        for z in (1.35,1.85):box('exhibit-vision-edge',(x+.44,front-.01,z),(.55,.12,.055),'wood')
        for z in (.25,2.20):box('exhibit-strap',(x+.44,front-.07,z),(.81,.035,.065),'iron')
        box('exhibit-bolt',(x+.73,front-.10,.96),(.27,.06,.045),'metal')
        angle=math.radians(-76) if i==2 else 0
        join_door('DOOR_EXHIBIT_'+str(i+1),(x,front,.14),angle,'exhibit',None)
        DOORS[-1]['open_angle']=math.radians(-76)
    k.collection('EXHIBIT')
    cube('museum-label',(-4.2,-18.6,.75),(1.4,.08,.5),'iron',.015)
    k.text('museum-label-text','WOODEN CELL',(-4.2,-18.65,.81),.115,'white',maxwidth=1.2)

def uv_map():
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        if o.type!='MESH':continue
        uv=o.data.uv_layers.new(name='InteriorUV')
        for p in o.data.polygons:
            axis=max(range(3),key=lambda i:abs(p.normal[i]));axes=[i for i in range(3) if i!=axis]
            for li in p.loop_indices:
                co=o.matrix_world@o.data.vertices[o.data.loops[li].vertex_index].co
                uv.data[li].uv=(co[axes[0]]*.45,co[axes[1]]*.45)

def render_setup():
    k.setup_stage();sc=bpy.context.scene;sc.cycles.max_bounces=5
    for o in k.COL.objects:
        if o.type=='LIGHT':o.hide_render=True
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.35
    for y in (-16,-10,-4,2,8,14):
        d=bpy.data.lights.new('interior-softlight','AREA');d.energy=420;d.shape='DISK';d.size=2.5;d.color=(1,.83,.61)
        o=bpy.data.objects.new('interior-softlight',d);k.COL.objects.link(o);o.location=(0,y,6.18)
    for side in (-1,1):
        for y in (-12,-4,4,12):
            d=bpy.data.lights.new('cell-window-fill','AREA');d.energy=130;d.size=2;d.color=(.71,.84,1)
            o=bpy.data.objects.new('cell-window-fill',d);k.COL.objects.link(o);o.location=(side*5.9,y,5.9);o.rotation_euler=(Vector((0,y,3))-o.location).to_track_quat('-Z','Y').to_euler()
    sc.render.resolution_x=1200;sc.render.resolution_y=900

def camera(mode='corridor'):
    sc=bpy.context.scene;cam=sc.camera;cam.data.type='PERSP';cam.data.lens=21
    for c in bpy.data.collections:
        if c.name in ('ROOF','OUTER_WALLS','SKYLIGHTS'):c.hide_render=mode=='overview'
    if mode=='corridor':pos=(.12,-13.65,1.7);target=(0,9,3.25)
    elif mode=='upper':pos=(0,-14.9,5.25);target=(0,12,5.65)
    elif mode=='exhibit':pos=(-1.9,-21,1.9);target=(-4.25,-17.5,1.28);cam.data.lens=32
    else:pos=(25,-36,31);target=(0,0,2.6);cam.data.type='ORTHO';cam.data.ortho_scale=48
    cam.location=pos;cam.rotation_euler=(Vector(target)-cam.location).to_track_quat('-Z','Y').to_euler()

def export():
    sc=bpy.context.scene
    for c in bpy.data.collections:c.hide_render=False
    camera('corridor');bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources'/f'{k.ASSET}.blend'))
    copies=[];deps=bpy.context.evaluated_depsgraph_get()
    for c in list(sc.collection.children):
        if c.name=='STUDIO':continue
        if c.name.startswith('DOOR_'):
            copies.extend(o for o in c.objects if o.type=='MESH')
            continue
        groups={}
        for o in c.objects:
            if o.type!='MESH':continue
            data=bpy.data.meshes.new_from_object(o.evaluated_get(deps),depsgraph=deps)
            copy=bpy.data.objects.new(o.name if c.name.startswith('DOOR_') else 'GEO-'+c.name+'-'+o.name,data)
            sc.collection.objects.link(copy);copy.matrix_world=o.matrix_world.copy()
            groups.setdefault(o.name if c.name.startswith('DOOR_') else data.materials[0].name,[]).append(copy)
        for key,objs in groups.items():
            bpy.ops.object.select_all(action='DESELECT')
            for o in objs:o.select_set(True)
            bpy.context.view_layer.objects.active=objs[0]
            if len(objs)>1:bpy.ops.object.join()
            o=objs[0]
            if not c.name.startswith('DOOR_'):
                o.name='GEO-'+c.name+'-'+key.removeprefix('MAT-');bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
            else:o.name=key
            bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.triangulate(bm,faces=list(bm.faces))
            bad=[f for f in bm.faces if f.calc_area()<1e-10]
            if bad:bmesh.ops.delete(bm,geom=bad,context='FACES')
            bm.to_mesh(o.data);bm.free();copies.append(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in copies:o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'exports'/f'{k.ASSET}.glb'),export_format='GLB',use_selection=True,export_apply=True,export_animations=False,export_cameras=False,export_lights=False,export_yup=True)
    tris=sum(len(p.vertices)-2 for o in copies for p in o.data.polygons)
    pts=[o.matrix_world@Vector(v) for o in copies for v in o.bound_box]
    meta={'asset':k.ASSET,'blender':bpy.app.version_string,'triangles':tris,'render_meshes':len(copies),
          'glb_bytes':(ROOT/'exports'/f'{k.ASSET}.glb').stat().st_size,
          'dimensions_blender_xyz_m':[round(max(p[i] for p in pts)-min(p[i] for p in pts),3) for i in range(3)],
          'front_blender':'-Y','glb_up':'+Y','glb_front':'+Z','notes':['Photo-inspired interior, inferred floor plan; 28 cells, two galleries, central staircase, three wooden compartments.','31 separate door meshes retain hinge origins; no baked animation.','Visual GLB plus companion navigation and collider suggestions; engine physics not installed.']}
    (ROOT/'exports'/f'{k.ASSET}.json').write_text(json.dumps(meta,indent=2),encoding='utf-8')
    for o in copies:
        if not o.name.startswith('DOOR_'):bpy.data.objects.remove(o,do_unlink=True)
    return meta

def navigation():
    # Explicit coordinates are GLB/engine Y-up. Door collision must be updated at runtime.
    doors=[{a:b for a,b in d.items() if a!='object'} for d in DOORS]
    nav={'coordinate_system':'GLB Y-up, meters','spawn':[0,0,18.4],'exit':[0,0,-18.0],
         'floor_heights':[0,3.6],'corridor_clear_width':5.0,'gallery_width':1.30,
         'stairs':{'start':[0,0,-7.1],'end':[0,3.6,-14.35],'width':1.6,'steps':24,'rise':.15,'going':.30},
         'rooms':ROOMS,'doors':doors,'static_box_colliders':COLLIDERS,
         'ground_waypoints':[[0,0,18.4],[0,0,0],[1.65,0,-6.5],[1.65,0,-16.8],[0,0,-18]],
         'upper_waypoints':[[0,3.6,-15.1],[-1.85,3.6,-15.1],[-1.85,3.6,14.8],[1.85,3.6,14.8],[1.85,3.6,-15.1]],
         'notes':['Suggested colliders and height-aware paths, not an engine-ready baked navmesh.','Use a stair ramp or step-climbing controller; door leaves require dynamic colliders.']}
    (ROOT/'exports'/f'{k.ASSET}.navigation.json').write_text(json.dumps(nav,indent=2),encoding='utf-8')

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True);materials();architecture();roof();exhibit()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type in {'CURVE','FONT'}:o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH');uv_map();render_setup()
    sc=bpy.context.scene;draft='--draft' in sys.argv;camera('corridor')
    if '--export-only' in sys.argv:
        meta=export();navigation();print('PRISON_INTERIOR_COMPLETE',json.dumps(meta),flush=True);return
    sc.render.resolution_percentage=60 if draft else 100;sc.cycles.samples=12 if draft else 28
    sc.render.filepath=str(ROOT/'renders'/f'{k.ASSET}_{"draft" if draft else "hero"}.png');bpy.ops.render.render(write_still=True)
    if draft:return
    meta=export();navigation()
    for mode in ('overview','upper','exhibit'):
        camera(mode);sc.render.resolution_percentage=75;sc.cycles.samples=18
        sc.render.filepath=str(ROOT/'renders'/f'{k.ASSET}_{mode}.png');bpy.ops.render.render(write_still=True)
    print('PRISON_INTERIOR_COMPLETE',json.dumps(meta),flush=True)

if __name__=='__main__':main()
