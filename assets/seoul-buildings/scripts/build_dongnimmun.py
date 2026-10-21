"""Photo-inspired Dongnimmun miniature; authored masonry and open barrel vault."""
import bpy
import math
import random
import json
import importlib.util
from pathlib import Path
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('kit',Path(__file__).with_name('build_assets.py'))
k=importlib.util.module_from_spec(spec);spec.loader.exec_module(k)
k.ASSET='dongnimmun_gate'
_bevel=k.bevel
def stone_bevel(obj,width=.04,segments=1):
    return _bevel(obj,width,1)
k.bevel=stone_bevel
box,mesh,cyl=k.box,k.mesh,k.cylinder
R=3.35; SPRING=6.8; OUTER=3.87; HALF=5.9; DEPTH=4.8; TOP=12.0
random.seed(931)

def tube(name,pts,r,mat,closed=False):
    d=bpy.data.curves.new(name,'CURVE');d.dimensions='3D';d.bevel_depth=r;d.bevel_resolution=1
    s=d.splines.new('POLY');s.points.add(len(pts)-1)
    for p,co in zip(s.points,pts):p.co=(*co,1)
    s.use_cyclic_u=closed
    o=bpy.data.objects.new('GEO-'+name,d);k.COL.objects.link(o);d.materials.append(k.M[mat]);return o

def slab(name,points,y0,y1,mat,edge=0):
    n=len(points);v=[(x,y,z) for y in (y0,y1) for x,z in points]
    faces=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]
    faces += [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    o=mesh(name,v,faces,mat)
    if edge:k.bevel(o,edge,1)
    return o

def stone():return 'granite-'+str(random.choices(range(5),[5,3,3,2,1])[0])

def materials():
    for i,base in enumerate([(.64,.65,.60),(.70,.70,.65),(.58,.60,.57),(.66,.65,.58),(.53,.56,.53)]):
        m=k.material('granite-'+str(i),base,.88)
        # Small authored speckle tiles are embedded in GLB; no source-photo crop.
        im=bpy.data.images.new('Granite speckles '+str(i),width=128,height=128)
        pixels=[]
        rng=random.Random(901+i)
        for yy in range(128):
            for xx in range(128):
                fleck=rng.gauss(0,.035)
                if rng.random()<.045:fleck-=rng.uniform(.08,.16)
                wave=.012*math.sin(xx*.071)*math.sin(yy*.09)+.008*math.sin(xx*.23)*math.cos(yy*.17)
                pixels.extend([max(.05,min(.95,c+fleck+wave)) for c in base]+[1])
        im.pixels.foreach_set(pixels);im.pack()
        tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=im;tex.interpolation='Linear'
        m.node_tree.links.new(tex.outputs['Color'],m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    for name,rgb,rough in [('joint',(.27,.29,.26),.95),('carving',(.36,.39,.35),.92),
                           ('grass',(.25,.34,.12),1),('path',(.51,.53,.49),.9),
                           ('iron',(.14,.17,.15),.65),('studio',(.28,.36,.35),.9)]:k.material(name,rgb,rough)

def field_stone(x0,x1,z0,z1,y0,y1):
    # Divide at the center so the circular cutoff has one contiguous interval.
    if x0<0<x1:
        field_stone(x0,0,z0,z1,y0,y1);field_stone(0,x1,z0,z1,y0,y1);return
    if z1<=SPRING:
        if x1<=-R or x0>=R:box('wall-ashlar',((x0+x1)/2,(y0+y1)/2,(z0+z1)/2),(x1-x0,y1-y0,z1-z0),stone(),.009)
        return
    if z0>=SPRING+OUTER or abs(x0)>=OUTER and abs(x1)>=OUTER:
        box('wall-ashlar',((x0+x1)/2,(y0+y1)/2,(z0+z1)/2),(x1-x0,y1-y0,z1-z0),stone(),.009);return
    cutoff=math.sqrt(max(0,OUTER**2-max(0,z1-SPRING)**2))
    if x0>=0:x0=max(x0,cutoff+.006)
    else:x1=min(x1,-cutoff-.006)
    if x1-x0<.055:return
    bottom=[]
    for i in range(9):
        x=x0+(x1-x0)*i/8
        z=max(z0,SPRING+math.sqrt(max(0,OUTER**2-x*x))+.012) if abs(x)<OUTER else z0
        bottom.append((x,min(z,z1-.002)))
    pts=bottom+[(x1,z1),(x0,z1)]
    slab('arch-spandrel-block',pts,y0,y1,stone(),.005)

def architecture():
    k.collection('ARCH_STRUCTURE')
    for s in (-1,1):
        box('pier-core',(s*(HALF+R)/2,0,SPRING/2),((HALF-R),DEPTH,SPRING),'joint')
        box('pier-footing',(s*4.64,0,.23),(2.67,5.02,.46),'granite-2',.035)
    pts=[(-HALF,SPRING),(-R,SPRING)]
    pts += [(R*math.cos(math.pi-i*math.pi/48),SPRING+R*math.sin(math.pi-i*math.pi/48)) for i in range(1,49)]
    pts += [(HALF,SPRING),(HALF,TOP),(-HALF,TOP)]
    slab('vault-and-spandrel-core',pts,-DEPTH/2,DEPTH/2,'joint')
    # True stone barrel vault, five depth courses and 25 radial wedges.
    k.collection('ARCH_VOUSSOIRS')
    for j in range(5):
        y0=-2.48+j*.992+.008;y1=y0+.976
        for i in range(25):
            a=i*math.pi/25+.003;b=(i+1)*math.pi/25-.003
            pts=[(R*math.cos(a),SPRING+R*math.sin(a)),(R*math.cos(b),SPRING+R*math.sin(b)),
                 (OUTER*math.cos(b),SPRING+OUTER*math.sin(b)),(OUTER*math.cos(a),SPRING+OUTER*math.sin(a))]
            slab('radial-arch-stone',pts,y0,y1,'granite-'+str((i+j)%3),.008)
    k.collection('MASONRY')
    # Front and back ashlar, with the opening cut to the actual arch curve.
    for side in (-1,1):
        y0,y1=(-2.48,-2.38) if side==-1 else (2.38,2.48)
        for row in range(29):
            z0=.46+row*.395+.009;z1=min(TOP-.025,z0+.375)
            if z1<=z0:continue
            if z0<SPRING:
                spans=[(-HALF,-R),(R,HALF)]
            else:spans=[(-HALF,HALF)]
            for left,right in spans:
                x=left
                while x<right-.04:
                    w=min(random.uniform(.66,1.08),right-x)
                    if w>.045:field_stone(x+.009,x+w-.009,z0,z1,y0,y1)
                    x+=w
    # Complete outside elevations and tunnel piers, not front-only facades.
    for s in (-1,1):
        for row in range(29):
            z=.46+row*.395+.196
            for j in range(6):
                box('outer-side-ashlar',(s*(HALF+.025),-2.0+j*.8,z),(.10,.78,.375),stone())
            if z<SPRING-.05:
                for j in range(6):
                    box('passage-side-ashlar',(s*(R-.025),-2.0+j*.8,z),(.10,.78,.375),stone())
    # Stepped spring-line capitals and front/rear pilasters.
    k.collection('MOULDINGS')
    for y in (-2.53,2.53):
        for s in (-1,1):
            x=s*3.72
            for z,w,d,h in [(6.36,.65,.32,.13),(6.51,.83,.39,.16),(6.69,1.01,.46,.17),(6.87,1.10,.51,.14)]:
                box('impost-capital',(x,y,z),(w,d,h),'granite-1',.018)
            box('pilaster-shaft',(x,y,4.05),(.36,.24,3.55),'granite-2',.025)
            box('pilaster-base',(x,y,2.23),(.55,.34,.26),'granite-1',.018)
            for z in (4.12,4.25,5.83,5.98):box('pilaster-collar',(x,y,z),(.43,.30,.095),'granite-1',.012)
    # Quoin edges give the silhouette alternating protruding stone courses.
    for s in (-1,1):
        for side in (-1,1):
            for row in range(1,27,2):
                box('corner-quoin',(s*5.69,side*2.46,.46+row*.395+.19),(.48,.23,.36),'granite-1',.015)
    for z,w,d,h in [(12.02,12.05,5.03,.20),(12.20,12.20,5.18,.16),(12.33,11.94,4.98,.12)]:
        box('upper-entablature',(0,0,z),(w,d,h),'granite-1',.02)
    # Full terrace surface and a low rear/front balustrade.
    box('terrace-floor',(0,0,12.38),(11.5,4.6,.12),'granite-2',.02)
    k.collection('BALUSTRADE')
    for side in (-1,1):
        y=side*2.22
        for i in range(15):baluster(-4.15+i*8.3/14,y,12.44)
        box('balustrade-handrail',(0,y,13.37),(9.1,.36,.16),'granite-1',.025)
    for x in (-5.13,5.13):
        # Massive rectangular end towers, stepped caps and stone ball finials.
        for z,w,d,h in [(12.69,1.58,5.0,.64),(13.16,1.66,5.08,.20),(13.34,1.82,5.19,.17),
                         (13.49,1.58,4.96,.13),(13.61,1.28,4.65,.12)]:
            box('end-tower-tier',(x,0,z),(w,d,h),'granite-1' if z>13 else 'granite-0',.025)
        for y in (-2.05,2.05):
            cyl('finial-seat',(x,y,13.72),.30,.11,'granite-2',24)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,radius=.28,location=(x,y,13.94))
            o=k.link(bpy.context.object,'stone-ball-finial','granite-1')
            for p in o.data.polygons:p.use_smooth=True
        for y in (-2.54,2.54):
            for z in (12.70,13.02):box('tower-joint',(x,y,z),(1.57,.01,.014),'joint')

def baluster(x,y,z):
    profile=[(0,.13),(.06,.15),(.12,.12),(.20,.105),(.27,.16),(.35,.17),(.43,.135),(.50,.085),(.65,.08),(.72,.13),(.77,.14),(.83,.10)]
    n=12;verts=[]
    for zz,r in profile:
        verts.extend([(x+r*math.cos(i*math.tau/n),y+r*math.sin(i*math.tau/n),z+zz) for i in range(n)])
    faces=[]
    for j in range(len(profile)-1):
        faces.extend([(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for i in range(n)])
    faces += [tuple(range(n-1,-1,-1)),tuple((len(profile)-1)*n+i for i in range(n))]
    o=mesh('turned-stone-baluster',verts,faces,'granite-1')
    for p in o.data.polygons:p.use_smooth=True

def carvings():
    k.collection('INSCRIPTIONS')
    box('inscription-framed-slab',(0,-2.535,11.53),(4.70,.18,.83),'carving',.025)
    box('inscription-face',(0,-2.64,11.53),(4.58,.045,.73),'granite-1',.012)
    font=bpy.data.fonts.load('C:/Windows/Fonts/malgunbd.ttf')
    # Photo shows historical right-to-left reading order: visible left to right 문 립 독.
    t=k.text('photo-order-hangul','문  립  독',(0,-2.685,11.30),.64,'carving',maxwidth=2.55)
    t.data.font=font;t.data.extrude=.012;t.data.bevel_depth=.004
    for x in (-1.82,1.82):
        radius=.155
        tube('taegeuk-carved-ring',[(x+radius*math.cos(a),-2.692,11.53+radius*math.sin(a)) for a in [i*math.tau/48 for i in range(48)]],.012,'carving',True)
        pts=[]
        for i in range(25):
            a=math.pi/2+i*math.pi/24;pts.append((x+.0775*math.cos(a),-2.695,11.6075+.0775*math.sin(a)))
        for i in range(25):
            a=math.pi/2-i*math.pi/24;pts.append((x+.0775*math.cos(a),-2.695,11.4525+.0775*math.sin(a)))
        tube('taegeuk-carved-divider',pts,.010,'carving')
        for dx,dz,broken in [(-.25,.24,()),(.25,.24,(0,1,2)),(-.25,-.24,(1,)),(.25,-.24,(0,2))]:
            angle=math.pi/4 if dx*dz<0 else -math.pi/4
            for j in range(3):
                for offset,length in ([(-.045,.065),(.045,.065)] if j in broken else [(0,.16)]):
                    cx=x+dx+(j-1)*.046*math.sin(angle)+offset*math.cos(angle)
                    cz=11.53+dz+(j-1)*.046*math.cos(angle)-offset*math.sin(angle)
                    bar=box('trigram-carving',(cx,-2.692,cz),(length,.015,.018),'carving',.002)
                    bar.rotation_euler.y=angle
    k.collection('KEYSTONES')
    for side in (-1,1):
        slab('sculpted-keystone',[(-.34,10.62),(.34,10.62),(.28,10.15),(0,9.98),(-.28,10.15)],side*2.48,side*2.70,'granite-1',.015)
        y=side*2.72
        for i in range(8):
            a=i*math.tau/8
            tube('keystone-leaf',[(0,y,10.28),(.14*math.cos(a-.22),y,10.28+.14*math.sin(a-.22)),(.20*math.cos(a),y,10.28+.20*math.sin(a)),(.14*math.cos(a+.22),y,10.28+.14*math.sin(a+.22)),(0,y,10.28)],.012,'carving')
    # Stone spouts under the cornice, as in the reference.
    for x in (-3.8,3.8):
        o=cyl('stone-spout',(x,-2.71,11.92),.16,.44,'granite-2',16);o.rotation_euler.x=math.pi/2
        o=cyl('spout-opening',(x,-2.94,11.92),.09,.012,'joint',16);o.rotation_euler.x=math.pi/2

def site():
    k.collection('SITE')
    box('site-base',(0,-1.4,-.22),(16.5,17.8,.44),'granite-2',.08)
    box('walkway-foundation',(0,-1.4,.015),(4.15,17.5,.03),'joint')
    for row in range(28):
        for col in range(6):
            box('paving-slab',(-1.72+col*.69,-9.94+row*.63,.055),(.675,.615,.07),'path')
    for s in (-1,1):
        box('grass-bed',(s*5.24,-1.4,.055),(6.05,17.45,.11),'grass',.03)
        for j in range(22):
            box('walkway-curb',(s*2.15,-9.78+j*.79,.16),(.20,.775,.32),'granite-2',.015)
        for j in range(11):
            x=s*(2.45+j*.51)
            box('front-edge-stone',(x,-10.17,.13),(.49,.20,.27),'granite-1',.015)
    # Low rope fence only along the approach; the central route stays clear.
    for s in (-1,1):
        for y in (-8.6,-6.1,-3.6):
            cyl('lawn-rope-post',(s*2.46,y,.45),.035,.73,'iron',10)
        for a,b in [(-8.6,-6.1),(-6.1,-3.6)]:
            tube('lawn-rope',[(s*2.46,a,.70),(s*2.46,(a+b)/2,.54),(s*2.46,b,.70)],.013,'iron')
    k.collection('FORECOURT_PILLARS')
    for s in (-1,1):
        x=s*4.65;y=-5.65
        box('old-pillar-footing',(x,y,.25),(2.1,1.85,.42),'granite-2',.10)
        box('old-pillar-pedestal',(x,y,.86),(1.52,1.43,.84),'granite-3',.05)
        # A tapered, slightly irregular monolithic shaft, not an ornamental modern post.
        pts=[(-.64,-.61),(.63,-.63),(.66,.57),(-.61,.65)]
        vs=[(x+xx,y+yy,1.23) for xx,yy in pts]+[(x+xx*.88,y+yy*.92,7.00+dz) for (xx,yy),dz in zip(pts,[.035,-.025,.015,-.02])]
        o=mesh('old-stone-pillar',vs,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],'granite-2');k.bevel(o,.045,2)
        for zz in (.59,1.03):
            tube('pedestal-carving',[(x-.56,y-.729,zz),(x-.45,y-.729,zz+.07),(x+.45,y-.729,zz+.07),(x+.56,y-.729,zz)],.015,'carving')
    # Small unlettered stone marker, kept separate from historical inscriptions.
    box('small-stone-marker',(-4.35,-6.7,.58),(.40,.30,.88),'granite-1',.04)

def uv_map():
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        if o.type!='MESH':continue
        uv=o.data.uv_layers.new(name='StoneUV')
        for p in o.data.polygons:
            axis=max(range(3),key=lambda i:abs(p.normal[i]));axes=[i for i in range(3) if i!=axis]
            for li in p.loop_indices:
                co=o.matrix_world@o.data.vertices[o.data.loops[li].vertex_index].co
                uv.data[li].uv=(co[axes[0]]*.8,co[axes[1]]*.8)

def frame(back=False):
    sc=bpy.context.scene;cam=sc.camera;target=Vector((0,-1.4,6.1))
    direction=Vector((.40,-1.5,.44) if not back else (-.65,1.5,.70)).normalized()
    cam.location=target+direction*55;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update();inv=cam.matrix_world.inverted()
    pts=[inv@(o.matrix_world@Vector(v)) for o in sc.objects if o.type=='MESH' and o.users_collection[0].name!='STUDIO' for v in o.bound_box]
    xs,ys=[p.x for p in pts],[p.y for p in pts];aspect=sc.render.resolution_x/sc.render.resolution_y
    cam.data.ortho_scale=max(max(xs)-min(xs),(max(ys)-min(ys))*aspect)*1.12
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,0))
k.frame_camera=frame

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True);materials();architecture();carvings();site()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type in {'FONT','CURVE'}:o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH');uv_map();k.setup_stage()
    sc=bpy.context.scene;sc.render.resolution_x=1200;sc.render.resolution_y=1200
    draft='--draft' in __import__('sys').argv
    frame();sc.render.resolution_percentage=55 if draft else 100;sc.cycles.samples=12 if draft else 24
    sc.render.filepath=str(ROOT/'renders'/('dongnimmun_gate_draft.png' if draft else 'dongnimmun_gate_hero.png'))
    bpy.ops.render.render(write_still=True)
    if draft:return
    k.export_asset()
    meta_path=ROOT/'exports'/'dongnimmun_gate.json';meta=json.loads(meta_path.read_text())
    meta['notes']=['Photo-inspired miniature, approximate game proportions, not a measured replica.',
                   'Open arch and complete barrel vault; separate site, forecourt pillars, inscription and balustrade groups.',
                   'Photo-order Hangul on front; rear inscription omitted because no rear reference was supplied.',
                   'Embedded authored granite textures; no external files required by GLB.']
    meta['arch_clearance_m']={'width_at_ground':6.6,'spring_height':SPRING,'crown_height':SPRING+R,'depth':DEPTH}
    meta_path.write_text(json.dumps(meta,indent=2),encoding='utf-8')
    frame(True);sc.render.resolution_percentage=80;sc.cycles.samples=20
    sc.render.filepath=str(ROOT/'renders'/'dongnimmun_gate_rear.png');bpy.ops.render.render(write_still=True)
    print('DONGNIMMUN_COMPLETE',json.dumps(meta),flush=True)

if __name__=='__main__':main()
