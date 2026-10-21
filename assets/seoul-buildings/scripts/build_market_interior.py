"""Noryangjin-inspired playable interior kit, cutaway roof, metres and Z up."""
import bpy, math, json, sys, importlib.util
from pathlib import Path
from mathutils import Vector
from collections import deque

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
spec=importlib.util.spec_from_file_location('kit',HERE/'build_assets.py')
k=importlib.util.module_from_spec(spec); spec.loader.exec_module(k)
k.ASSET='noryangjin_market_interior'
box,mesh,beam,cyl=k.box,k.mesh,k.beam,k.cylinder
FONT=None
COLLIDERS=[]; STALLS=[]

def collider(name,loc,dims,ground=True):
    x,y,z=loc; w,d,h=dims
    COLLIDERS.append({'name':name,'center':[x,z,-y],'size':[w,h,d],'blocks_ground_navigation':ground})

def solid(name,loc,dims,mat,edge=0,ground=True):
    o=box(name,loc,dims,mat,edge)
    collider(name,loc,dims,ground)
    return o

def label(name,body,loc,size,mat='sign-white',rot=0):
    o=k.text(name,body,loc,size,mat,rotation=(math.pi/2,0,rot))
    if any(ord(c)>127 for c in body): o.data.font=FONT
    o.data.extrude=.003
    return o

def ico(name,loc,scale,mat):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1,location=loc)
    o=k.link(bpy.context.object,name,mat); o.scale=scale
    return o

def fish(x,y,z,size=.33):
    ico('fish-body',(x,y,z),(size,size*.27,size*.22),'fish')
    mesh('fish-tail',[(x+size*.7,y,z),(x+size*1.4,y-size*.3,z),(x+size*1.4,y+size*.3,z)],[(0,1,2)],'fish-dark')
    ico('fish-eye',(x-size*.65,y-size*.2,z+.08*size),(.025,.025,.025),'frame')

def crab(x,y,z):
    ico('crab-shell',(x,y,z),(.18,.15,.07),'crab')
    for side in (-1,1):
        for j in range(3):
            beam('crab-leg',(x+side*.1,y+(j-1)*.07,z),(x+side*.3,y+(j-1)*.13,z-.025),.018,'crab')

def tub(x,y,z,r=.28):
    cyl('wash-basin',(x,y,z),r,.19,'basin',16)
    cyl('basin-water',(x,y,z+.099),r-.035,.009,'water',16)

def tank(x,y,z,w=1.5,d=1.25,h=.7):
    box('aquarium-blue-base',(x,y,z+.08),(w,d,.16),'tank-blue',.03)
    box('aquarium-water',(x,y,z+.31),(w-.1,d-.1,.34),'water')
    for dx in (-w/2,w/2):
        box('aquarium-side',(x+dx,y,z+h/2),(.02,d,h),'tank-glass')
    for dy in (-d/2,d/2):
        box('aquarium-pane',(x,y+dy,z+h/2),(w,.02,h),'tank-glass')
    for dx in (-w/2,w/2):
        for dy in (-d/2,d/2):
            box('aquarium-corner',(x+dx,y+dy,z+h/2),(.045,.045,h),'tank-blue')
    for dy in (-d/2,d/2): box('tank-rim',(x,y+dy,z+h),(w+.06,.05,.06),'tank-blue')
    for dx in (-w/2,w/2): box('tank-rim',(x+dx,y,z+h),(.05,d,.06),'tank-blue')
    for dx,dy in [(-.3,-.2),(.22,.2)]: fish(x+dx,y+dy,z+.52,.24)

def foam_stack(x,y,levels,base=0):
    for j in range(levels):
        box('foam-seafood-box',(x,y,base+j*.29+.16),(.72,.55,.27),'foam',.025)
        box('foam-box-lid',(x,y,base+j*.29+.295),(.76,.59,.045),'foam-light',.015)

NAMES=['바다수산','푸른수산','싱싱수산','해오름수산','우리수산','은빛수산',
       '항구수산','청해수산','오늘수산','진주수산','동해수산','남해수산']

def stall(x,y,index,detail):
    # Whole stall footprint reserved for counters, staff work area and small props.
    collider('stall-'+str(index),(x,y,1.2),(4,3.8,2.4))
    STALLS.append({'id':index,'name':NAMES[index-1],'position':[x,0,-(y-2.65)],'radius':.65})
    k.collection('STALL_%02d'%index)
    for dx in (-1.65,1.65):
        for dy in (-1.5,1.5): box('steel-stall-leg',(x+dx,y+dy,.48),(.07,.07,.95),'steel')
    box('blue-display-base',(x,y-.95,.55),(3.9,1.75,1.05),'tank-blue',.045)
    box('stainless-counter',(x,y-.95,1.1),(4,1.85,.09),'steel',.025)
    box('rear-workbench',(x,y+1.3,.72),(3.8,.8,.12),'steel',.025)
    for dx in (-1.65,1.65): box('rear-workbench-leg',(x+dx,y+1.3,.34),(.06,.6,.68),'steel')
    box('stall-header-case',(x,y-.55,3.15),(2.1,.14,.88),'frame',.04)
    box('purple-shop-sign',(x,y-.635,3.12),(1.98,.025,.72),'purple-sign',.02)
    # Two-sided signs remain readable from both ends of an aisle.
    label('shop-name',NAMES[index-1],(x,y-.66,3.09),.31)
    label('shop-number','C - %03d'%index,(x,y-.66,3.65),.18,'purple-sign')
    box('sign-back',(x,y-.465,3.12),(1.98,.025,.72),'purple-sign',.02)
    label('shop-name-back',NAMES[index-1],(x,y-.445,3.09),.31,rot=math.pi)
    for dx in (-.85,.85): beam('hanging-sign-rod',(x+dx,y-.55,3.6),(x+dx,y-.55,4.05),.025,'steel')
    if not detail: return
    tank(x-.95,y-.95,1.15,1.7,1.45,.65)
    for j in range(2):
        xx=x+.48+j*.85
        box('seafood-tray',(xx,y-.95,1.2),(.76,1.4,.12),'tray',.025)
        box('ice-bed',(xx,y-.95,1.265),(.67,1.3,.04),'ice',.025)
        if (index+j)%3:
            for yy in (-.36,.16,.46): fish(xx-.07,y-.95+yy,1.34,.23)
        else:
            for yy in (-.35,.25): crab(xx,y-.95+yy,1.36)
    foam_stack(x-1.45,y+1.2,3+index%3,.78)
    foam_stack(x-.6,y+1.2,2,.78)
    tub(x+1.25,y+.7,.16)
    tub(x+.55,y+.8,.16,.22)
    cyl('vendor-stool',(x,y+.3,.38),.23,.08,'basin',12)
    for dx in (-.12,.12): box('stool-leg',(x+dx,y+.3,.19),(.04,.3,.35),'steel')
    box('price-plate',(x+.95,y-1.87,1.2),(1.25,.03,.3),'cream')
    label('seafood-label','활어 · 꽃게',(x+.95,y-1.9,1.2),.16,'navy')

def railing(x1,x2,y,z):
    for i in range(math.ceil((x2-x1)/1.8)+1):
        x=min(x2,x1+i*1.8)
        box('balcony-post',(x,y,z+.55),(.055,.055,1.1),'steel')
    box('balcony-glass',((x1+x2)/2,y,z+.52),(x2-x1,.025,.96),'tank-glass')
    box('balcony-handrail',((x1+x2)/2,y,z+1.1),(x2-x1,.065,.065),'steel')
    collider('balcony-rail',((x1+x2)/2,y,z+.55),(x2-x1,.1,1.1),False)

def build(detail=True):
    k.collection('FLOOR')
    box('floor-foundation',(0,0,-.25),(32,30,.34),'floor-edge',.06)
    box('ochre-market-floor',(0,0,-.035),(31.7,29.7,.07),'ochre')
    for x in range(-15,16,2): box('tile-grout',(x,0,.003),(.012,29.5,.006),'grout')
    for y in range(-14,15,2): box('tile-grout',(0,y,.003),(31.5,.012,.006),'grout')
    for x in (-7.65,0,7.65):
        box('drain-channel',(x,0,.008),(.17,26,.015),'steel-dark')
        for y in range(-12,13): box('drain-grate',(x,y,.02),(.19,.045,.015),'steel')
    k.collection('STRUCTURE')
    solid('rear-wall',(0,14.85,3.7),(32,.3,7.4),'cream')
    for x in (-15.85,15.85):
        solid('cutaway-side-wall',(x,0,.6),(.3,30,1.2),'cream')
        box('blue-wall-base',(x*.988,0,.28),(.03,30,.55),'navy')
    for x in (-9.5,9.5): solid('cutaway-front-wall',(x,-14.85,.35),(13,.3,.7),'cream')
    for x in (-14.5,14.5):
        for y in (-9,-1,8):
            if x>0 and y==8: continue
            solid('square-column',(x,y,2.2),(.65,.65,4.4),'cream',.025)
            box('column-blue-base',(x,y,.55),(.68,.68,1.1),'navy')
            label('column-id','C%02d'%(int(y+12)),(x,y-.34,2.2),.27,'navy')
    for x in (-10,0,10): solid('balcony-support',(x,12,1.95),(.6,.6,3.9),'cream',.025)
    # Balcony is an actual traversable second level; stair connects its right end.
    solid('mezzanine-slab',(0,13.05,4.05),(31.4,3.6,.3),'cream',.03,False)
    box('balcony-floor',(0,13.05,4.215),(31.3,3.55,.03),'upper-floor')
    railing(-15.5,12.7,11.25,4.23)
    railing(14.7,15.5,11.25,4.23)
    # 24 low-rise steps, 1.8m wide, with a smooth ramp collider in companion JSON.
    k.collection('STAIRS')
    for i in range(24):
        h=(i+1)*.175; y=3+(i+.5)*.35
        box('stair-step',(13.7,y,h/2),(1.8,.35,h),'cream')
        box('stair-nosing',(13.7,y-.16,h+.006),(1.8,.035,.012),'steel-dark')
    for x in (12.78,14.62):
        beam('stair-handrail',(x,3,.95),(x,11.4,5.15),.045,'steel')
        for i in range(0,25,4):
            beam('stair-baluster',(x,3+i*.35,i*.175),(x,3+i*.35,i*.175+.95),.025,'steel')
        collider('stair-side-rail',(x,7.2,2.7),(.1,8.4,5.4),False)
    collider('stair-footprint',(13.7,7.2,2.1),(1.9,8.4,4.2))
    # Pipe racks and suspended lighting leave the top open for a game camera.
    k.collection('OVERHEAD')
    for y in (-7,-1,5):
        for x1,x2 in [(-14.5,-2.5),(2.5,14.5)]:
            beam('sign-support-pipe',(x1,y-.55,4.05),(x2,y-.55,4.05),.045,'steel-dark')
        for x in (-10.5,-4.8,4.8,10.5):
            box('light-housing',(x,y+1,4.05),(1.6,.5,.12),'steel-dark',.025)
            box('fluorescent-diffuser',(x,y+1,3.98),(1.48,.4,.025),'light')
    k.collection('BRANDING')
    box('main-wayfinding',(0,10.95,3.17),(7,.18,.7),'navy',.03)
    label('main-wayfinding-text','노량진 수산시장  |  활어 판매장',(0,10.84,3.17),.38)
    for x in (-8,2,10):
        box('upper-shop-header',(x,14.65,6.1),(5,.09,.7),'purple-sign')
        label('upper-shop-label','수산식당' if x!=2 else '시장 안내',(x,14.58,6.1),.45)
        box('upper-shop-door',(x,14.65,5.15),(1.5,.07,1.7),'upper-glass')
    label('exit-label','출구  EXIT',(0,-14.5,.02),.45,'navy')
    # Lay the floor label horizontal, facing incoming player.
    bpy.context.view_layer.update()
    exit_o=bpy.data.objects['GEO-exit-label']; exit_o.rotation_euler=(0,0,0)
    for y in (-11,9):
        box('floor-direction-panel',(0,y,.017),(3.4,.75,.015),'navy',.06)
        o=label('floor-direction','활어시장  ↑',(0,y,.03),.34)
        o.rotation_euler=(0,0,0)
    idx=0
    for y in (-7,-1,5):
        for x in (-10.5,-4.8,4.8,10.5):
            idx+=1; stall(x,y,idx,detail)
    k.collection('SERVICE')
    for x in (-8,3):
        solid('rear-service-counter',(x,13.7,.6),(4,1.5,1.2),'tank-blue',.04)
        box('rear-counter-top',(x,13.7,1.24),(4.1,1.6,.08),'steel')
        for j in range(4): foam_stack(x-1.4+j*.9,13.7,3,1.28)

def frame(back=False):
    scene=bpy.context.scene; cam=scene.camera
    target=Vector((0,0,1.8)); direction=Vector((.45,-1.1,1.05)).normalized()
    cam.data.type='ORTHO'; cam.location=target+direction*65
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update()
    inv=cam.matrix_world.inverted()
    pts=[inv@(o.matrix_world@Vector(c)) for o in scene.objects if o.type=='MESH' and o.users_collection[0].name!='STUDIO' for c in o.bound_box]
    xs,ys=[p.x for p in pts],[p.y for p in pts]
    cam.data.ortho_scale=max(max(xs)-min(xs),(max(ys)-min(ys))*scene.render.resolution_x/scene.render.resolution_y)*1.12
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,0))
k.frame_camera=frame

def navigation():
    # Engine-neutral data uses exported glTF coordinates: X right, Y up, Z front.
    data={'asset':k.ASSET,'units':'metres','coordinates':'glTF Y-up; Blender (x,y,z) -> (x,z,-y)',
          'player_radius':.35,'player_height':1.8,'spawn':[0,0,13.5],
          'exit':{'center':[0,1,14.5],'size':[5.5,2,1]},
          'floor':{'min_xz':[-15.6,-14.6],'max_xz':[15.6,14.6],'height':0},
          'balcony':{'min_xz':[-15.5,-14.6],'max_xz':[15.5,-11.25],'height':4.23},
          'stair_ramp':{'min_xz':[12.8,-11.4],'max_xz':[14.6,-3],'low_edge_z':-3,'high_edge_z':-11.4,'low_height':0,'high_height':4.2},
          'colliders':COLLIDERS,'interaction_points':STALLS,
          'notes':['Install colliders and stair height interpolation in your engine. GLB contains visual meshes only.','Upper-floor navigation requires height-aware movement. Ground BFS does not validate upper-floor physics.']}
    # Check player clearance and connectivity to every stall using conservative AABBs.
    step=.2; radius=.35; minx,minz=-15.6,-14.6; nx,nz=157,147
    obstacles=[c for c in COLLIDERS if c['blocks_ground_navigation']]
    def world(p): return (minx+p[0]*step,minz+p[1]*step)
    def free(p):
        x,z=world(p)
        if x<minx+radius or x>15.6-radius or z<minz+radius or z>14.6-radius:return False
        return not any(abs(x-c['center'][0])<c['size'][0]/2+radius and abs(z-c['center'][2])<c['size'][2]/2+radius for c in obstacles)
    def grid(pos): return (round((pos[0]-minx)/step),round((pos[2]-minz)/step))
    start=grid(data['spawn']); assert free(start)
    visited={start}; q=deque([start])
    while q:
        i,j=q.popleft()
        for p in ((i+1,j),(i-1,j),(i,j+1),(i,j-1)):
            if 0<=p[0]<nx and 0<=p[1]<nz and p not in visited and free(p):visited.add(p);q.append(p)
    for stall in STALLS: assert grid(stall['position']) in visited,stall
    assert grid([13.7,0,-2.3]) in visited,'Stair approach blocked'
    report={'status':'PASS','player_radius':radius,'grid_metres':step,'reachable_stalls':len(STALLS),'reachable_cells':len(visited),'stair_approach_reachable':True,'upper_floor_physics':'not simulated'}
    (ROOT/'exports'/(k.ASSET+'.navigation.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
    (ROOT/'reports'/'market-interior-navigation.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print('NAVIGATION_OK',json.dumps(report),flush=True)

def extra_render(kind):
    scene=bpy.context.scene; cam=scene.camera
    if kind=='plan':
        cam.data.type='ORTHO'; cam.data.ortho_scale=37
        cam.location=(0,0,45); cam.rotation_euler=(0,0,0)
        scene.render.resolution_x=1200;scene.render.resolution_y=1200
    else:
        cam.data.type='PERSP';cam.data.lens=23
        cam.location=(.3,-13.2,3.3)
        cam.rotation_euler=(Vector((0,4,1.9))-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.render.resolution_x=1400;scene.render.resolution_y=900
    scene.render.resolution_percentage=100;scene.cycles.samples=32
    scene.render.filepath=str(k.RENDERS/(k.ASSET+'_'+kind+'.png'))
    bpy.ops.render.render(write_still=True)

def main():
    global FONT
    bpy.ops.wm.read_factory_settings(use_empty=True);k.palette()
    if 'logo' in k.M:bpy.data.materials.remove(k.M.pop('logo'))
    for image in list(bpy.data.images):
        if image.users==0:bpy.data.images.remove(image)
    FONT=bpy.data.fonts.load('C:/Windows/Fonts/malgunbd.ttf')
    for name,c,r,m in [('ochre',(.6,.32,.1),.28,.05),('floor-edge',(.3,.27,.2),.85,0),('grout',(.42,.25,.11),.6,0),('cream',(.79,.79,.7),.65,0),('navy',(.025,.085,.19),.55,0),('tank-blue',(.015,.19,.55),.35,.15),('water',(.025,.32,.4),.18,.35),('steel',(.48,.55,.56),.3,.65),('steel-dark',(.1,.14,.16),.5,.5),('foam',(.79,.83,.8),.9,0),('foam-light',(.93,.94,.89),.9,0),('fish',(.52,.68,.7),.3,.5),('fish-dark',(.12,.3,.34),.4,.3),('crab',(.46,.17,.07),.45,.05),('ice',(.7,.84,.86),.32,.1),('tray',(.65,.57,.35),.55,.1),('basin',(.53,.04,.035),.5,0),('upper-floor',(.48,.39,.26),.55,0),('upper-glass',(.17,.31,.34),.25,.5),('studio',(.28,.36,.35),.9,0)]:
        k.material(name,c,r,m)
    k.material('purple-sign',(.38,.015,.52),.4,emission=.35)
    k.material('sign-white',(.94,.94,.87),.6,emission=.15)
    k.material('light',(.95,.96,1),.35,emission=1.5)
    mat=k.material('tank-glass',(.18,.52,.6),.18)
    mat.diffuse_color=(.18,.52,.6,.23)
    mat.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.23
    mat.surface_render_method='DITHERED'
    draft='--draft' in sys.argv;block='--blockout' in sys.argv
    build(not block);navigation()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type=='FONT':o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH')
    k.setup_stage()
    for matname in ('light','purple-sign','sign-white'):k.M[matname].cycles.emission_sampling='NONE'
    bpy.context.scene.render.resolution_x=1600;bpy.context.scene.render.resolution_y=1200
    k.render(k.ASSET+('_blockout' if block else '_draft' if draft else '_hero'),draft=draft or block)
    if not draft and not block:
        k.export_asset()
        path=ROOT/'exports'/(k.ASSET+'.json');meta=json.loads(path.read_text())
        meta['notes']=['Cutaway interior with alpha-blended aquarium and balcony glazing.','Visual GLB; separate .navigation.json supplies colliders, spawn, exit, stair ramp and 12 interaction points.','Photo-inspired layout, not surveyed dimensions.']
        path.write_text(json.dumps(meta,indent=2),encoding='utf-8')
        extra_render('aisle');extra_render('plan')

if __name__=='__main__':main()
