"""Photo-inspired Seodaemun Prison History Hall exterior, meters, front -Y."""
import bpy, math, random, json, sys, importlib.util
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('kit',Path(__file__).with_name('build_assets.py'))
k=importlib.util.module_from_spec(spec);spec.loader.exec_module(k)
k.ASSET='seodaemun_prison'
box,mesh=k.box,k.mesh
original_bevel=k.bevel
k.bevel=lambda o,w=.04,segments=1:original_bevel(o,w,1)
random.seed(62)

def slab(name,points,y0,y1,mat):
    n=len(points);v=[(x,y,z) for y in (y0,y1) for x,z in points]
    return mesh(name,v,[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],mat)

def tube(name,pts,r,mat):
    d=bpy.data.curves.new(name,'CURVE');d.dimensions='3D';d.bevel_depth=r;d.bevel_resolution=1
    s=d.splines.new('POLY');s.points.add(len(pts)-1)
    for p,co in zip(s.points,pts):p.co=(*co,1)
    o=bpy.data.objects.new('GEO-'+name,d);k.COL.objects.link(o);d.materials.append(k.M[mat]);return o

def materials():
    for name,c,rough,metal in [
        ('brick',(.45,.16,.09),.91,0),('brick-trim',(.39,.115,.065),.87,0),
        ('stone',(.67,.63,.53),.86,0),('stone-light',(.78,.73,.62),.84,0),
        ('roof',(.045,.055,.058),.85,0),('recess',(.045,.05,.048),.95,0),
        ('glass',(.09,.20,.24),.28,.55),('frame',(.32,.40,.40),.55,.35),
        ('iron',(.12,.075,.065),.7,.4),('sign',(.16,.14,.12),.8,0),
        ('paving',(.47,.46,.42),.95,0),('cobble',(.52,.45,.36),.92,0),
        ('grass',(.20,.28,.11),1,0),('white',(.86,.85,.78),.75,0),
        ('flag-blue',(.03,.21,.31),.7,0),('studio',(.28,.36,.35),.9,0)]:k.material(name,c,rough,metal)
    # Authored running-bond masonry texture: seams are baked into color, portable to GLB.
    m=k.M['brick'];im=bpy.data.images.new('Authored running-bond red brick',width=512,height=512)
    rng=random.Random(900);tones={(r,c):rng.uniform(-.065,.065) for r in range(16) for c in range(9)}
    pix=[]
    for y in range(512):
        row=y//32
        for x in range(512):
            xx=(x+(32 if row%2 else 0))%512;col=xx//64
            joint=y%32<2 or xx%64<2
            noise=rng.uniform(-.024,.024)
            if joint:rgb=(.41+noise,.35+noise,.29+noise)
            else:
                a=tones[row,col]+noise
                aged=.09 if rng.random()<.025 else 0
                rgb=(.59+a+aged,.285+a*.65+aged,.205+a*.5+aged)
            pix.extend([max(.03,min(.95,c)) for c in rgb]+[1])
    im.pixels.foreach_set(pix);im.pack()
    tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im
    m.node_tree.links.new(tex.outputs['Color'],m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    # Republic of Korea flag, drawn without borrowing any pixels from the reference photo.
    m=k.material('taegeukgi',(.9,.9,.9),.8);im=bpy.data.images.new('Taegeukgi',width=384,height=256)
    pix=[]
    for py in range(256):
        for px in range(384):
            x=(px-192)/256;y=(py-128)/256;rgb=(.94,.94,.90)
            r=.205
            if x*x+y*y<r*r:
                red=y>=0
                if (x+r/2)**2+y*y<(r/2)**2:red=True
                if (x-r/2)**2+y*y<(r/2)**2:red=False
                rgb=(.80,.055,.12) if red else (.015,.22,.49)
            for cx,cy,ang,broken in [(-.37,.27,-.65,[False]*3),(.37,-.27,-.65,[True]*3),(.37,.27,.65,[True,False,True]),(-.37,-.27,.65,[False,True,False])]:
                dx=x-cx;dy=y-cy;u=dx*math.cos(ang)+dy*math.sin(ang);v=-dx*math.sin(ang)+dy*math.cos(ang)
                for j in range(3):
                    if abs(u)<.105 and abs(v-(j-1)*.048)<.014 and (not broken[j] or abs(u)>.018):rgb=(.035,.04,.045)
            pix.extend((*rgb,1))
    im.pixels.foreach_set(pix);im.pack();tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im
    m.node_tree.links.new(tex.outputs['Color'],m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])

def profile(cx,w,bottom,h,arch=False):
    if not arch:return [(cx-w/2,bottom),(cx+w/2,bottom),(cx+w/2,bottom+h),(cx-w/2,bottom+h)]
    r=w/2;spring=bottom+h-r
    return [(cx-r,bottom),(cx+r,bottom)]+[(cx+r*math.cos(i*math.pi/20),spring+r*math.sin(i*math.pi/20)) for i in range(21)]

def cut_windows(wall,windows,y):
    cutters=[slab('temporary-window-cut',profile(x,w,z,h,a),y-.35,y+.55,'recess') for x,z,w,h,a in windows]
    bpy.ops.object.select_all(action='DESELECT')
    for o in cutters:o.select_set(True)
    bpy.context.view_layer.objects.active=cutters[0];bpy.ops.object.join();cutter=cutters[0]
    mod=wall.modifiers.new('Recessed window openings','BOOLEAN');mod.operation='DIFFERENCE';mod.solver='EXACT';mod.object=cutter
    bpy.context.view_layer.objects.active=wall;bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter,do_unlink=True)

def window(x,z,w,h,y,arch=False,door=False):
    slab('window-shadow',profile(x,w,z,h,arch),y+.39,y+.42,'recess')
    slab('window-glass',profile(x,w-.13,z+.06,h-.12,arch),y+.22,y+.25,'glass')
    spring=z+h-(w/2 if arch else 0)
    for xx in (x-w/2+.045,x+w/2-.045):box('window-jamb',(xx,y+.16,(z+spring)/2),(.08,.12,spring-z),'frame')
    for zz in (z+.04,spring):box('window-transom',(x,y+.16,zz),(w,.12,.08),'frame')
    cols=3 if w>1.5 else 2
    for i in range(1,cols):box('vertical-mullion',(x-w/2+w*i/cols,y+.12,(z+spring)/2),(.045,.09,spring-z),'frame')
    for i in range(1,5):box('horizontal-mullion',(x,y+.12,z+(spring-z)*i/5),(w,.09,.037),'frame')
    box('stone-sill',(x,y-.10,z-.09),(w+.32,.45,.16),'stone',.025)
    if arch:
        pts=[(x+w/2*math.cos(i*math.pi/24),y+.14,spring+w/2*math.sin(i*math.pi/24)) for i in range(25)]
        tube('arched-frame',pts,.045,'frame')
        for a in (math.pi/4,math.pi/2,3*math.pi/4):tube('fanlight-spoke',[(x,y+.13,spring),(x+w/2*math.cos(a),y+.13,spring+w/2*math.sin(a))],.024,'frame')
        for i in range(17):
            a=i*math.pi/17+.012;b=(i+1)*math.pi/17-.012;r=w/2+.035;R=r+.32
            slab('radial-brick-arch',[(x+r*math.cos(a),spring+r*math.sin(a)),(x+R*math.cos(a),spring+R*math.sin(a)),(x+R*math.cos(b),spring+R*math.sin(b)),(x+r*math.cos(b),spring+r*math.sin(b))],y-.12,y+.03,'brick-trim')
    else:box('brick-window-header',(x,y-.05,z+h+.14),(w+.28,.24,.24),'brick-trim',.018)
    if door:
        for xx in (x-.50,x+.50):box('door-lower-panel',(xx,y+.10,z+.54),(.85,.09,1.05),'frame',.015)
        for xx in (x-.13,x+.13):box('door-handle',(xx,y-.005,z+1.25),(.045,.07,.32),'stone-light',.01)

def building():
    k.collection('BUILDING')
    central=slab('central-gabled-body',[(-7,0),(7,0),(7,11.8),(0,17.2),(-7,11.8)],-5,5,'brick')
    windows=[(x,6.7,1.95,3.65,True) for x in (-3.25,0,3.25)]
    windows += [(x,2.0,.63,1.85,False) for x in (-5.5,-4.4,-3.3,3.3,4.4,5.5)]
    windows += [(x,13.65,.34,1.3,False) for x in (-1,0,1)]
    windows += [(0,1.05,2.25,3.15,True)]
    cut_windows(central,windows,-5)
    for x,z,w,h,a in windows:window(x,z,w,h,-5,a,x==0 and z==1.05)
    for side in (-1,1):
        cx=side*11.4
        wing=slab('side-wing',[(cx-4.4,0),(cx+4.4,0),(cx+4.4,11.6),(cx,12.55),(cx-4.4,11.6)],-4.55,4.4,'brick')
        wins=[(cx+dx,z,1.02,2.25 if z>5 else 1.9,False) for dx in (-3.25,-1.08,1.08,3.25) for z in (2,7)]
        cut_windows(wing,wins,-4.55)
        for x,z,w,h,a in wins:window(x,z,w,h,-4.55)
        # Side and rear windows follow the same rhythm; unseen elevations are inferred.
        for yy in (-2.5,.2,2.9):
            for zz in (2.9,8.0):
                box('side-window-recess',(side*15.815,yy,zz),(.07,1.18,2.05),'recess')
                box('side-glass',(side*15.86,yy,zz),(.04,1.04,1.91),'glass')
                for dy in (-.57,0,.57):box('side-mullion',(side*15.90,yy+dy,zz),(.06,.045,2.05),'frame')
                for dz in (-1,-.5,0,.5,1):box('side-crossbar',(side*15.90,yy,zz+dz),(.06,1.18,.045),'frame')
                box('side-sill',(side*15.94,yy,zz-1.09),(.30,1.40,.15),'stone')
        for xx in (cx-3.3,cx-1.1,cx+1.1,cx+3.3):
            for zz in (2,7):
                o=box('rear-window',(xx,4.43,zz+1),(1.05,.06,2),'glass')
                for dz in (0,.5,1,1.5,2):box('rear-crossbar',(xx,4.48,zz+dz),(1.08,.06,.045),'frame')
                for dx in (-.52,0,.52):box('rear-mullion',(xx+dx,4.48,zz+1),(.045,.06,2),'frame')
        # Short gable parapet and roof planes, with narrow coping.
        for a,b in [((cx-4.46,11.66),(cx,12.63)),((cx,12.63),(cx+4.46,11.66))]:
            slab('wing-roof-plane',[a,b,(b[0],b[1]+.10),(a[0],a[1]+.10)],-4.45,4.5,'roof')
            tube('wing-coping',[(a[0],-4.62,a[1]+.13),(b[0],-4.62,b[1]+.13)],.065,'brick-trim')
        for xx in (cx-4.36,cx,cx+4.36):
            ht=12.52 if xx==cx else 11.7
            box('wing-pilaster',(xx,-4.69,ht/2),(.22,.32,ht),'brick',.015)
        box('wing-foundation',(cx,0,.32),(8.87,9,.64),'brick-trim',.025)
        tube('rainwater-downpipe',[(side*15.50,-4.82,.5),(side*15.50,-4.82,8.85),(side*15.42,-4.69,9.25)],.085,'frame')
        box('rainwater-hopper',(side*15.48,-4.75,9.35),(.42,.40,.53),'frame',.04)
    for a,b in [((-7.06,11.86),(0,17.29)),((0,17.29),(7.06,11.86))]:
        slab('central-roof-plane',[a,b,(b[0],b[1]+.10),(a[0],a[1]+.10)],-4.92,5.12,'roof')
        tube('gable-coping',[(a[0],-5.08,a[1]+.14),(b[0],-5.08,b[1]+.14)],.07,'brick-trim')
    for xx in (-7,7):box('central-pilaster',(xx,-5.08,5.96),(.32,.29,11.92),'brick',.025)
    for xx in (-5.9,-5.1,-4.3,-3.5,-2.7,-1.9,-1.1,-.3,.5,1.3,2.1,2.9,3.7,4.5,5.3,6.1):
        top=17.2-abs(xx)*5.4/7
        if abs(xx)<1.4:continue
        box('gable-brick-rib',(xx,-5.045,(11.65+top)/2),(.10,.13,top-11.65),'brick-trim')
    for zz in (5.85,6.12):box('central-string-course',(0,-5.11,zz),(9.8,.28,.11),'brick-trim',.01)
    # Rear central elevation and a service door.
    for xx in (-4.5,-2.25,0,2.25,4.5):
        for zz in (3,8):
            box('rear-central-glass',(xx,5.035,zz),(1.1,.06,2.3),'glass')
            for dz in (-1.15,-.6,0,.6,1.15):box('rear-central-bar',(xx,5.08,zz+dz),(1.18,.07,.045),'frame')
    box('service-door',(0,5.09,1.2),(1.4,.10,2.4),'frame',.02)

def entry():
    k.collection('ENTRANCE')
    for i in range(7):box('entrance-step',(0,-8.1+i*.34,(i+1)*.075),(7.6-i*.12,3.1-i*.34,(i+1)*.15),'stone',.018)
    box('door-landing',(0,-5.9,1.04),(5.5,1.8,.18),'stone-light',.02)
    for side in (-1,1):
        x=side*2.25
        box('portico-column',(x,-5.85,2.94),(.52,.55,3.77),'stone',.025)
        for z,w in [(1.17,.73),(4.55,.70),(4.7,.85)]:box('column-capital',(x,-5.85,z),(w,.76,.20),'stone-light',.02)
        tube('stair-hand-rail',[(side*3.6,-9.35,.85),(side*3.6,-6.55,1.85),(side*3.6,-5.4,1.85)],.042,'iron')
        for j in range(8):
            y=-9.22+j*.38;bottom=.15+j*.13
            tube('stair-baluster',[(side*3.6,y,bottom),(side*3.6,y,bottom+.76)],.023,'iron')
    box('portico-entablature',(0,-5.7,4.94),(8.2,1.9,.36),'stone-light',.035)
    box('portico-lintel',(0,-5.7,4.68),(6.8,1.65,.20),'stone',.02)
    for side in (-1,1):
        x=side*4.5
        box('wall-lamp-bracket',(x,-5.16,1.7),(.12,.30,.10),'iron')
        box('wall-lantern',(x,-5.32,1.94),(.19,.19,.36),'iron',.02)
        box('wall-lantern-pane',(x,-5.425,1.96),(.12,.015,.24),'stone-light')
    k.collection('SIGNAGE')
    o=k.text('museum-name','서대문형무소역사관',(0,-6.665,4.96),.29,'sign',maxwidth=6.4)
    o.data.font=bpy.data.fonts.load('C:/Windows/Fonts/malgunbd.ttf')

def flags():
    k.collection('FLAGS')
    for side in (-1,1):
        x=side*6.8;y=-6.7
        k.cylinder('flagpole',(x,y,5.05),.055,10.1,'frame',16)
        k.cylinder('flagpole-base',(x,y,.15),.22,.3,'stone',16)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=6,radius=.105,location=(x,y,10.18));k.link(bpy.context.object,'flagpole-finial','stone-light')
        verts=[];faces=[];nx=20;ny=8
        for j in range(ny+1):
            for i in range(nx+1):
                u=i/nx;v=j/ny
                verts.append((x-2.35*u,y+.15*math.sin(u*math.pi*3)*u,8.55+1.50*v+.16*math.sin(u*math.pi*2)*u))
        for j in range(ny):
            for i in range(nx):
                a=j*(nx+1)+i;faces.append((a,a+1,a+nx+2,a+nx+1))
        o=mesh('korean-flag' if side<0 else 'museum-flag',verts,faces,'taegeukgi' if side<0 else 'white')
        uv=o.data.uv_layers.new(name='FlagUV')
        for p in o.data.polygons:
            p.use_smooth=True
            for li in p.loop_indices:
                vi=o.data.loops[li].vertex_index;uv.data[li].uv=(1-(vi%(nx+1))/nx,(vi//(nx+1))/ny)
        if side>0:
            # Simple generic museum monogram, not a claim to reproduce its official logo.
            o=k.text('museum-flag-label','HISTORY',(x-1.16,y-.12,9.28),.28,'flag-blue',maxwidth=1.65)

def site():
    k.collection('SITE')
    box('plaza-base',(0,-1.9,-.24),(38,25,.48),'paving',.08)
    box('front-cobble-bed',(0,-11.9,.015),(18,4.4,.03),'cobble')
    for r in range(8):
        for c in range(36):
            box('plaza-cobble',(-8.75+c*.5+(.12 if r%2 else 0),-13.8+r*.50,.055),(.48,.48,.07),'stone' if random.random()<.22 else 'cobble')
    for side in (-1,1):
        box('lawn-strip',(side*18,1.2,.06),(1.3,17.2,.12),'grass',.02)
        for i in range(7):box('plaza-border',(side*10.2,-13.55+i*.65,.10),(.24,.63,.20),'stone')
    k.collection('SITE_DETAILS')
    for side in (-1,1):
        for j in range(30):
            x=side*(4.2+j*.40)
            box('forecourt-fence-picket',(x,-5.7,.69),(.042,.045,1.25),'iron')
        for zz in (.28,1.15):box('fence-rail',(side*10,-5.7,zz),(12,.055,.055),'iron')
        for x in (side*4.2,side*10,side*15.8):box('fence-post',(x,-5.7,.72),(.085,.085,1.44),'iron',.008)
    for x in (-9.4,-7.8,8.2,9.2,10.2):
        box('information-plinth',(x,-7,.12),(.89,.70,.24),'sign',.02)
        box('information-board',(x,-7,1.14),(.84,.16,1.85),'frame',.02)
        box('information-panel',(x,-7.095,1.19),(.69,.025,1.59),'stone-light')
        for z in (1.65,1.45,1.25,1.05,.85):box('panel-text-line',(x,-7.115,z),(.48,.012,.022),'sign')

def uv_map():
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        if o.type!='MESH' or o.data.uv_layers:continue
        uv=o.data.uv_layers.new(name='ArchitectureUV')
        for p in o.data.polygons:
            axis=max(range(3),key=lambda i:abs(p.normal[i]));axes=[i for i in range(3) if i!=axis]
            for li in p.loop_indices:
                co=o.matrix_world@o.data.vertices[o.data.loops[li].vertex_index].co
                uv.data[li].uv=(co[axes[0]]/3.2,co[axes[1]]/3.2)

def frame(back=False):
    sc=bpy.context.scene;cam=sc.camera;target=Vector((0,-1.8,6.0))
    direction=Vector((.28,-1.5,.36) if not back else (-.85,1.5,.85)).normalized()
    cam.location=target+direction*80;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update();inv=cam.matrix_world.inverted()
    pts=[inv@(o.matrix_world@Vector(v)) for o in sc.objects if o.type=='MESH' and o.users_collection[0].name!='STUDIO' for v in o.bound_box]
    xs,ys=[p.x for p in pts],[p.y for p in pts];aspect=sc.render.resolution_x/sc.render.resolution_y
    cam.data.ortho_scale=max(max(xs)-min(xs),(max(ys)-min(ys))*aspect)*1.10
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,0))
k.frame_camera=frame

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True);materials();building();entry();flags();site()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type in {'FONT','CURVE'}:o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH');uv_map();k.setup_stage()
    sc=bpy.context.scene;sc.render.resolution_x=1400;sc.render.resolution_y=1100
    draft='--draft' in sys.argv;frame();sc.render.resolution_percentage=55 if draft else 100;sc.cycles.samples=12 if draft else 32
    sc.render.filepath=str(ROOT/'renders'/('seodaemun_prison_draft.png' if draft else 'seodaemun_prison_hero.png'));bpy.ops.render.render(write_still=True)
    if draft:return
    k.export_asset()
    p=ROOT/'exports'/'seodaemun_prison.json';meta=json.loads(p.read_text())
    meta['notes']=['Photo-inspired main history hall exterior, not the entire prison complex or a measured reconstruction.',
      'Opaque recessed glazing; no playable interior, physics collision or game placement.',
      'Rear and side elevations are inferred. Separate BUILDING, ENTRANCE, SIGNAGE, FLAGS, SITE and SITE_DETAILS groups.',
      'Two authored embedded textures: running-bond masonry and Taegeukgi.']
    p.write_text(json.dumps(meta,indent=2),encoding='utf-8')
    frame(True);sc.render.resolution_percentage=75;sc.cycles.samples=24
    sc.render.filepath=str(ROOT/'renders'/'seodaemun_prison_rear.png');bpy.ops.render.render(write_still=True)
    print('SEODAEMUN_COMPLETE',json.dumps(meta),flush=True)

if __name__=='__main__':main()
