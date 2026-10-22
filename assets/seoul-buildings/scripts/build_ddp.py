"""Reference-inspired DDP exterior: continuous freeform shell and roof park."""
import bpy, math, random, json, sys, importlib.util
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('kit',Path(__file__).with_name('build_assets.py'))
k=importlib.util.module_from_spec(spec);spec.loader.exec_module(k);k.ASSET='ddp'
box,mesh=k.box,k.mesh
random.seed(714)

def material_setup():
    for name,col,r,m in [('silver',(.58,.65,.68),.39,.65),('silver-edge',(.52,.59,.61),.40,.58),
        ('glass',(.025,.075,.09),.23,.4),('frame',(.14,.20,.21),.4,.65),
        ('concrete',(.62,.62,.55),.88,0),('path',(.75,.75,.67),.86,0),
        ('grass',(.16,.30,.065),.95,0),('grass-light',(.25,.38,.10),.95,0),
        ('soil',(.11,.15,.06),1,0),('paving',(.43,.46,.44),.9,0),
        ('joint',(.26,.30,.29),.95,0),('black',(.04,.065,.065),.7,0),
        ('white',(.85,.88,.81),.65,0),('studio',(.28,.36,.35),.9,0)]:k.material(name,col,r,m)
    k.material('entrance-light',(.9,.78,.51),.5,emission=.8)
    # One repeatable authored panel atlas; fine joints and varying alloy tone.
    m=k.M['silver'];im=bpy.data.images.new('DDP authored aluminium panel atlas',width=1024,height=512)
    rng=random.Random(203);tones={(r,c):rng.uniform(-.045,.045) for r in range(8) for c in range(16)}
    pixels=[]
    for y in range(512):
        row=y//64
        for x in range(1024):
            col=x//64;seam=x%64<1 or y%64<1
            t=tones[row,col]+rng.uniform(-.005,.005)
            if seam:rgb=(.48,.53,.55)
            else:rgb=(.74+t,.78+t,.80+t)
            pixels.extend((*rgb,1))
    im.pixels.foreach_set(pixels);im.pack();tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im
    m.node_tree.links.new(tex.outputs['Color'],m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])

def tube(name,pts,r,mat):
    d=bpy.data.curves.new(name,'CURVE');d.dimensions='3D';d.bevel_depth=r;d.bevel_resolution=1
    s=d.splines.new('POLY');s.points.add(len(pts)-1)
    for p,co in zip(s.points,pts):p.co=(*co,1)
    o=bpy.data.objects.new('GEO-'+name,d);k.COL.objects.link(o);d.materials.append(k.M[mat]);return o

def catmull(points,steps=12):
    out=[]
    for i in range(len(points)-1):
        a=points[max(0,i-1)];b=points[i];c=points[i+1];d=points[min(len(points)-1,i+2)]
        for j in range(steps):
            t=j/steps
            p=[.5*(2*bb+(-aa+cc)*t+(2*aa-5*bb+4*cc-dd)*t*t+(-aa+3*bb-3*cc+dd)*t*t*t) for aa,bb,cc,dd in zip(a,b,c,d)]
            out.append(Vector(p) if len(p)<=4 else p)
    out.append(Vector(points[-1]) if len(points[-1])<=4 else points[-1]);return out

def sweep(name,control,mat='silver',steps=14,rings=40,closed=False):
    # Control values: XY, center height, half-width, half-height. Smooth Frenet section.
    path=catmull([control[-1]]+control+[control[0],control[1]],steps)[steps:-steps] if closed else catmull(control,steps)
    vs=[];faces=[];dist=[0]
    for i,p in enumerate(path):
        if i:dist.append(dist[-1]+(Vector(p[:2])-Vector(path[i-1][:2])).length)
        a=path[i-1] if i else (path[-2] if closed else path[0])
        b=path[i+1] if i<len(path)-1 else (path[1] if closed else path[-1])
        t=Vector((b[0]-a[0],b[1]-a[1],0)).normalized();n=Vector((-t.y,t.x,0))
        for j in range(rings):
            v=j*math.tau/rings
            # Elliptical cross section with slight asymmetric crown creates a soft overhang.
            off=p[3]*math.cos(v)
            vs.append((p[0]+n.x*off,p[1]+n.y*off,p[2]+p[4]*math.sin(v)+.12*math.cos(v)))
    for i in range(len(path)-1):
        for j in range(rings):a=i*rings+j;b=i*rings+(j+1)%rings;faces.append((a,b,b+rings,a+rings))
    if not closed:faces.extend([tuple(range(rings-1,-1,-1)),tuple((len(path)-1)*rings+j for j in range(rings))])
    o=mesh(name,vs,faces,mat);uv=o.data.uv_layers.new(name='ShellPanelUV')
    for p in o.data.polygons:
        p.use_smooth=len(p.vertices)==4
        for li in p.loop_indices:
            vi=o.data.loops[li].vertex_index;i,j=divmod(vi,rings)
            jj=rings if j==0 and any(o.data.loops[q].vertex_index%rings==rings-1 for q in p.loop_indices) else j
            uv.data[li].uv=(dist[i]/16,jj/rings*3.2)
    return o

def closed_outline(pts,steps=10):
    arr=[pts[-1]]+pts+[pts[0],pts[1]]
    out=[]
    for i in range(1,len(pts)+1):
        a,b,c,d=[Vector(v) for v in arr[i-1:i+3]]
        for j in range(steps):
            t=j/steps;out.append(.5*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t))
    return out

def zpark(x,y):return 4.95+.06*y+.38*math.sin(x*.12)+.24*math.sin(y*.18)

def patch(name,outline,mat,zfun,thickness=.12):
    pts=closed_outline(outline,8);n=len(pts);cx=sum(v.x for v in pts)/n;cy=sum(v.y for v in pts)/n
    # Concentric rings preserve a smooth roof grade; closed sidewalls give the lawn thickness.
    vs=[(cx,cy,zfun(cx,cy))];faces=[]
    for r in range(1,9):
        for p in pts:
            x=cx+(p.x-cx)*r/8;y=cy+(p.y-cy)*r/8;vs.append((x,y,zfun(x,y)))
    for j in range(n):faces.append((0,1+j,1+(j+1)%n))
    for r in range(7):
        for j in range(n):a=1+r*n+j;b=1+r*n+(j+1)%n;faces.append((a,b,b+n,a+n))
    base=len(vs)
    for p in pts:vs.append((p.x,p.y,zfun(p.x,p.y)-thickness))
    for j in range(n):a=1+7*n+j;b=1+7*n+(j+1)%n;faces.append((a,base+j,base+(j+1)%n,b))
    faces.append(tuple(base+j for j in range(n-1,-1,-1)))
    o=mesh(name,vs,faces,mat)
    for p in o.data.polygons:p.use_smooth=len(p.vertices)<10
    return o

def shell():
    k.collection('SHELL')
    sweep('main-freeform-crescent',[
        (-29,10,5.6,5.2,2.8),(-32,1,7.8,7.3,4.2),(-26,-9,9.2,9.8,4.6),
        (-12,-15,9.5,10.4,4.5),(5,-14,9.2,10.5,4.1),(21,-8,8.1,8.8,3.8),
        (30,2,6.4,6.6,3.4),(27,12,4.8,5.4,2.3),
        (12,18,4.6,5.8,1.35),(-1,21,4.6,5.7,1.35),(-14,23,4.8,6.5,1.35),
        (-26,19,5.2,6.2,1.65)],closed=True)
    # Park substrate bridges the two wings, leaving the underside visible at the front.
    outline=[(-25,10),(-21,3),(-12,0),(-4,3),(4,1),(16,5),(23,12),(17,19),(5,21),(-8,20),(-19,21)]
    patch('undulating-park-deck',outline,'silver-edge',zpark,1.2)
    # Central rooftop skylights and a silver ventilation fin.
    for x,y,ang in [(-8,3,-.3),(8,10,.4)]:
        o=k.prism('roof-skylight',[(x-2,y-1),(x+2,y-.6),(x+1.6,y+1.1),(x-1.6,y+.9)],zpark(x,y)+.15,.6,'glass',.12)
    sweep('rooftop-light-well',[(-1,12,6.3,1.6,.65),(1,14,6.5,1.5,.7),(4,15,6.1,.6,.3)],steps=10,rings=24)

def gardens():
    k.collection('ROOF_GARDENS')
    for name,points,mat in [
        ('west-green-roof',[(-25,13),(-21,7),(-17,3),(-11,2),(-8,6),(-13,12),(-22,17)],'grass'),
        ('rear-green-roof',[(-24,20),(-17,24),(-8,23),(-4,20),(-12,18),(-20,18)],'grass-light'),
        ('east-green-roof',[(3,4),(9,4),(18,9),(19,13),(13,14),(7,11)],'grass'),
        ('north-green-roof',[(-3,17),(1,14),(6,16),(14,17),(17,19),(6,20)],'grass-light')]:
        patch(name,points,mat,lambda x,y:zpark(x,y)+.16,.13)
    k.collection('ROOF_PATHS')
    for pts in [[(-25,18),(-15,16),(-6,11),(0,5),(7,1)], [(-6,11),(3,13),(14,15),(24,13)]]:
        path=catmull(pts,14);verts=[]
        for i,p in enumerate(path):
            a=path[max(0,i-1)];b=path[min(len(path)-1,i+1)];t=(b-a).normalized();n=Vector((-t.y,t.x))
            for s in (-1,1):x,y=p+n*.65*s;verts.append((x,y,zpark(x,y)+.18))
        o=mesh('rooftop-walk',verts,[(i*2,i*2+1,i*2+3,i*2+2) for i in range(len(path)-1)],'path')
        for p in o.data.polygons:p.use_smooth=True

def glazing():
    k.collection('GLAZING')
    # Curved recessed lower floors create the deep cantilever seen in the photographs.
    path=catmull([(-29,-6),(-23,-13),(-10,-18),(6,-18),(20,-11),(26,-3)],14)
    vs=[]
    for p in path:vs.extend([(p.x,p.y,.25),(p.x,p.y,6.2)])
    o=mesh('curved-dark-glass-lobby',vs,[(2*i,2*i+2,2*i+3,2*i+1) for i in range(len(path)-1)],'glass')
    # Give glazing a real inner surface instead of a single outward-only plane.
    mod=o.modifiers.new('Glazing thickness','SOLIDIFY');mod.thickness=.12
    for p in o.data.polygons:p.use_smooth=True
    for i in range(0,len(path),2):
        p=path[i];tube('lobby-mullion',[(p.x,p.y-.04,.3),(p.x,p.y-.04,6.15)],.04,'frame')
    for z in (1.95,3.9):tube('lobby-transom',[(p.x,p.y-.04,z) for p in path],.035,'frame')
    # Dark ends and structural supports beneath the floating left-hand shell.
    for x,y in [(-28,-4),(-21,-10),(16,-9),(25,-1)]:
        k.cylinder('sloped-support',(x,y,2.7),.65,5.4,'concrete',20,radius2=.43)
    k.collection('ENTRANCES')
    for x,y in [(-8,-18.1),(10,-16.2)]:
        box('recessed-entry',(x,y,1.6),(3.8,.25,3.2),'black',.04)
        for dx in (-1.7,0,1.7):box('door-frame',(x+dx,y-.15,1.55),(.06,.08,3.1),'frame')
        box('door-light',(x,y-.16,3.15),(3.5,.10,.055),'entrance-light')
    o=k.text('ddp-sign','DDP',(-8,-18.27,3.75),.9,'white',maxwidth=3.6)

def ribbon(name,points,width,mat,wall=False):
    path=catmull(points,14);vs=[]
    for i,p in enumerate(path):
        a=path[max(0,i-1)];b=path[min(len(path)-1,i+1)];t=Vector((b.x-a.x,b.y-a.y,0)).normalized();n=Vector((-t.y,t.x,0))
        for s in (-1,1):vs.append(tuple(p+n*width/2*s))
    faces=[(i*2,i*2+2,i*2+3,i*2+1) for i in range(len(path)-1)]
    o=mesh(name,vs,faces,mat);mod=o.modifiers.new('Walkway thickness','SOLIDIFY');mod.thickness=.25
    for p in o.data.polygons:p.use_smooth=True
    if wall:
        for side in (0,1):
            wv=[]
            for i in range(len(path)):
                p=Vector(vs[i*2+side]);wv.extend([tuple(p),tuple(p+Vector((0,0,.95)))])
            o=mesh(name+'-curved-parapet',wv,[(2*i,2*i+2,2*i+3,2*i+1) for i in range(len(path)-1)],'concrete')
            mod=o.modifiers.new('Parapet thickness','SOLIDIFY');mod.thickness=.25
            for p in o.data.polygons:p.use_smooth=True

def site():
    k.collection('SITE')
    k.rounded('site-plinth',0,0,94,76,5,-.65,.65,'paving',steps=12)
    # Inset organic paving areas and lawn pockets.
    patch('front-plaza',[(-40,-29),(-25,-32),(2,-32),(31,-25),(39,-15),(34,-5),(27,-8),(17,-20),(-9,-25),(-33,-18)],'path',lambda x,y:.035,.09)
    for points in [[(34,13),(41,10),(43,1),(40,-2),(35,3)], [(-42,15),(-37,22),(-31,26),(-27,30),(-39,30)],[(12,28),(28,23),(37,24),(35,29),(22,32)]]:
        patch('landscape-pocket',points,'grass-light',lambda x,y:.16,.15)
    for x in range(-42,45,3):
        box('plaza-paving-joint',(x,-32,.023),(.025,7,.012),'joint')
    for y in (-34,-31,-28):box('plaza-cross-joint',(0,y,.024),(84,.02,.012),'joint')
    k.collection('RAMPS')
    ribbon('west-curved-approach',[(-41,-31,.25),(-37,-24,.8),(-33,-15,1.4),(-28,-7,2.8),(-24,2,4.0),(-23,9,5.6)],4.2,'path',True)
    ribbon('front-entry-ramp',[(5,-34,.2),(0,-28,.4),(-5,-23,.65),(-8,-18,.3)],4.3,'concrete',True)
    ribbon('east-park-access',[(42,24,.2),(36,23,.6),(30,20,1.7),(25,16,3.3),(22,13,5.7)],3.8,'path',True)
    # Broad pedestrian stairs at the east forecourt, separated for collision authoring.
    for i in range(12):box('plaza-step',(31+i*.45,-16, .11*(i+1)),(.48,5.2,.22*(i+1)),'concrete',.012)
    k.collection('SITE_DETAILS')
    for x,y in [(-37,-32),(-24,-32),(-10,-33),(7,-32),(25,-27),(39,-15),(41,6),(-41,7),(-30,30),(8,32)]:
        k.cylinder('plaza-bollard',(x,y,.55),.10,1.1,'frame',10)
    for x,y,rot in [(-28,-30,0),(18,-29,0),(39,0,1.57),(-40,15,1.1)]:
        o=box('sculpted-bench',(x,y,.38),(4.4,1,.76),'concrete',.22);o.rotation_euler.z=rot
    for x,y in [(-24,-26),(27,-23),(37,15)]:
        box('wayfinding-pillar',(x,y,1.25),(.55,.34,2.5),'black',.05)
        k.text('wayfinding','DDP',(x,y-.185,1.8),.18,'white',maxwidth=.42)

def frame(back=False,street=False):
    sc=bpy.context.scene;cam=sc.camera;target=Vector((0,0,4.5))
    direction=Vector((.68,-1.4,.96) if not back else (-.8,1.3,1.25)).normalized()
    if street:direction=Vector((.50,-1.5,.40)).normalized()
    cam.location=target+direction*180;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update();inv=cam.matrix_world.inverted()
    pts=[inv@(o.matrix_world@Vector(v)) for o in sc.objects if o.type=='MESH' and o.users_collection[0].name!='STUDIO' for v in o.bound_box]
    xs,ys=[p.x for p in pts],[p.y for p in pts];aspect=sc.render.resolution_x/sc.render.resolution_y
    cam.data.ortho_scale=max(max(xs)-min(xs),(max(ys)-min(ys))*aspect)*1.08
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,0))
k.frame_camera=frame

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True);material_setup();shell();gardens();glazing();site()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type in {'FONT','CURVE'}:o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH');k.setup_stage()
    # Large architecture needs broad reflection lights and a generous shadow floor.
    for o in bpy.context.scene.objects:
        if o.type=='LIGHT' and o.data.type=='AREA':o.location*=2.6;o.data.energy*=5;o.data.size*=2.5
    sc=bpy.context.scene;sc.render.resolution_x=1400;sc.render.resolution_y=1100
    draft='--draft' in sys.argv;frame();sc.render.resolution_percentage=55 if draft else 100;sc.cycles.samples=12 if draft else 32
    sc.render.filepath=str(ROOT/'renders'/('ddp_draft.png' if draft else 'ddp_hero.png'));bpy.ops.render.render(write_still=True)
    if draft:return
    k.export_asset();p=ROOT/'exports/ddp.json';meta=json.loads(p.read_text())
    meta['notes']=['Photo-inspired miniature exterior, not an exact architectural survey or complete interior.',
        'Continuous asymmetric crescent shell, recessed glazing, green rooftop islands and curved approaches.',
        'Separate SHELL, GLAZING, ROOF_GARDENS, ROOF_PATHS, ENTRANCES, RAMPS, SITE and SITE_DETAILS groups.',
        'Authored embedded aluminium panel texture; no source-photo pixels or watermarks.',
        'No physics colliders, navigation mesh, playable interior or game placement.']
    p.write_text(json.dumps(meta,indent=2),encoding='utf-8')
    for suffix,back,street in [('rear',True,False),('street',False,True)]:
        frame(back,street);sc.render.resolution_percentage=75;sc.cycles.samples=20
        sc.render.filepath=str(ROOT/'renders'/('ddp_'+suffix+'.png'));bpy.ops.render.render(write_still=True)
    print('DDP_COMPLETE',json.dumps(meta),flush=True)

if __name__=='__main__':main()
