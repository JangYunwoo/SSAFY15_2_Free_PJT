"""Stylized Yi Sun-sin and King Sejong monuments, authored meshes, metres."""
import bpy, math, sys, json, importlib.util
from pathlib import Path
from mathutils import Vector, Matrix

HERE=Path(__file__).resolve().parent; ROOT=HERE.parent
spec=importlib.util.spec_from_file_location('kit',HERE/'build_assets.py')
k=importlib.util.module_from_spec(spec);spec.loader.exec_module(k)
box,mesh,cyl,beam=k.box,k.mesh,k.cylinder,k.beam
FONT=None; BODY='bronze'; EDGE='bronze-edge'; DARK='bronze-dark'

def ellipsoid(name,loc,scale,mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,radius=1,location=loc)
    o=k.link(bpy.context.object,name,mat or BODY);o.scale=scale
    for p in o.data.polygons:p.use_smooth=True
    return o

def curve(name,points,radius,mat=None):
    data=bpy.data.curves.new(name,'CURVE');data.dimensions='3D';data.resolution_u=2
    data.bevel_depth=radius;data.bevel_resolution=1;data.resolution_u=2
    sp=data.splines.new('POLY');sp.points.add(len(points)-1)
    for p,co in zip(sp.points,points):p.co=(*co,1)
    obj=bpy.data.objects.new('GEO-'+name,data);k.COL.objects.link(obj)
    data.materials.append(k.M[mat or EDGE]);return obj

def loft(name,rings,mat=None,folds=0,n=40):
    # Rings: centre x/y/z, width and depth radii. Continuous cloth silhouette.
    verts=[]
    for j,(cx,cy,z,rx,ry) in enumerate(rings):
        for i in range(n):
            a=2*math.pi*i/n; wave=1+folds*math.cos(a*10+j*.18)
            verts.append((cx+rx*math.cos(a)*wave,cy+ry*math.sin(a)*wave,z))
    faces=[tuple(range(n-1,-1,-1)),tuple(range((len(rings)-1)*n,len(rings)*n))]
    faces += [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(rings)-1) for i in range(n)]
    o=mesh(name,verts,faces,mat or BODY)
    for p in o.data.polygons[2:]:p.use_smooth=True
    return o

def sleeve(name,points,radii,mat=None):
    verts=[];n=20
    for j,point in enumerate(points):
        tangent=Vector(points[min(j+1,len(points)-1)])-Vector(points[max(j-1,0)])
        z=tangent.normalized(); x=z.cross(Vector((0,1,0))).normalized();y=z.cross(x).normalized()
        rx,ry=radii[j]
        for i in range(n):
            a=i*2*math.pi/n;fold=1+.055*math.cos(7*a+j)
            verts.append(tuple(Vector(point)+fold*(x*rx*math.cos(a)+y*ry*math.sin(a))))
    faces=[tuple(range(n-1,-1,-1)),tuple(range((len(points)-1)*n,len(points)*n))]
    faces += [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(points)-1) for i in range(n)]
    o=mesh(name,verts,faces,mat or BODY)
    for p in o.data.polygons[2:]:p.use_smooth=True
    return o

def hand(name,origin,direction,opened=True,normal=(0,-1,0)):
    quat=Vector(direction).to_track_quat('Z','Y')
    if opened:
        zz=Vector(direction).normalized();xx=Vector(normal).cross(zz).normalized();yy=zz.cross(xx).normalized()
        quat=Matrix((xx,yy,zz)).transposed().to_quaternion()
    def world(p):return tuple(Vector(origin)+quat@Vector(p))
    palm=ellipsoid(name+'-palm',origin,(.18,.09,.23));palm.rotation_euler=quat.to_euler()
    if opened:
        for i,ln in enumerate((.22,.29,.27,.2)):
            xx=(i-1.5)*.082
            pts=[world((xx,0,.13)),world((xx*1.2,-.012,.24)),world((xx*1.4,-.045,.15+ln))]
            sleeve(name+'-finger',pts,[(.043,.043),(.038,.038),(.024,.024)])
        sleeve(name+'-thumb',[world((-.12,0,-.06)),world((-.25,-.03,.04)),world((-.29,-.03,.14))],[(.06,.05),(.05,.045),(.035,.03)])
    else:
        for i in range(4):
            xx=(i-1.5)*.078
            sleeve(name+'-curled-finger',[world((xx,0,.1)),world((xx,-.12,.19)),world((xx,-.17,.06))],[(.043,.043),(.041,.041),(.03,.03)])
        sleeve(name+'-thumb',[world((-.16,-.02,0)),world((-.1,-.19,.03)),world((.04,-.2,.02))],[(.06,.05),(.045,.045),(.03,.03)])

def face(z,king=False):
    # Merge overlapping volumes so the nose, cheekbones and ears read as one casting.
    parts=[ellipsoid('head',(0,-.02,z),(.35,.3,.46)),
           ellipsoid('jaw',(0,-.07,z-.22),(.25,.25,.25)),
           ellipsoid('nose-bridge',(0,-.3,z+.02),(.067,.1,.18)),
           ellipsoid('nose-tip',(0,-.37,z-.07),(.09,.085,.07))]
    for s in (-1,1):
        parts.append(ellipsoid('cheek',(s*.18,-.22,z-.1),(.14,.12,.14)))
        parts.append(ellipsoid('ear',(s*.345,0,z-.015),(.07,.065,.14)))
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    obj=parts[0];obj.name='GEO-sculpted-face'
    mod=obj.modifiers.new('Unified sculpt volumes','REMESH');mod.mode='VOXEL';mod.voxel_size=.027
    bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth=obj.modifiers.new('Soften sculpt','SMOOTH');smooth.factor=.6;smooth.iterations=3
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    dec=obj.modifiers.new('Game sculpt reduction','DECIMATE');dec.ratio=.45
    bpy.ops.object.modifier_apply(modifier=dec.name)
    for p in obj.data.polygons:p.use_smooth=True
    for s in (-1,1):
        ellipsoid('eyelid',(s*.135,-.297,z+.06),(.092,.026,.027),DARK)
        curve('brow',[(s*.045,-.29,z+.145),(s*.14,-.3,z+.17),(s*.23,-.25,z+.14)],.033)
        curve('moustache',[(0,-.34,z-.16),(s*.12,-.32,z-.19),(s*.23,-.26,z-.22)],.035,DARK)
    curve('mouth',[(-.1,-.305,z-.235),(0,-.32,z-.25),(.1,-.305,z-.235)],.014,DARK)
    loft('pointed-beard',[(0,-.13,z-.2,.22,.2),(0,-.21,z-.4,.18,.17),(0,-.18,z-.64,.09,.12),(0,-.11,z-.77,.022,.03)],DARK,.08,24)
    for x in (-.12,-.06,0,.06,.12):
        curve('beard-strand',[(x,-.33,z-.3),(x*.7,-.35,z-.47),(x*.25,-.25,z-.65)],.008,EDGE)
    cyl('neck',(0,.015,z-.52),.19,.42,BODY,20)

def label(name,body,loc,size,mat='letter',vertical=False):
    if vertical:body='\n'.join(body)
    o=k.text(name,body,loc,size,mat);o.data.font=FONT;o.data.extrude=.008
    o.data.space_line=1.08
    return o

def pedestal_blocks(w,d,z0,z1):
    for z in [z0+i*.62 for i in range(1,int((z1-z0)/.62)+1)]:
        box('stone-horizontal-joint',(0,-d/2-.006,z),(w,.014,.012),'stone-joint')
        box('stone-side-joint',(w/2+.006,0,z),(.014,d,.012),'stone-joint')
    for row in range(int((z1-z0)/.62)+1):
        for x in (-w/4,w/4):
            xx=x+(.18 if row%2 else -.18)
            box('stone-vertical-joint',(xx,-d/2-.008,z0+row*.62+.3),(.012,.016,.6),'stone-joint')

def turtle_ship():
    # Small symbolic turtle ship ornament on the front ledge.
    y=-1.72;z=1.95
    loft('turtle-ship-hull',[(0,y,z,.35,.6),(0,y,z+.16,.49,.72),(0,y,z+.26,.47,.7)],DARK,0,24)
    ellipsoid('turtle-ship-roof',(0,y,z+.35),(.46,.66,.25))
    for x in (-.38,-.19,0,.19,.38):
        curve('shell-roof-rib',[(x,y-.55,z+.41),(x,y,z+.6),(x,y+.55,z+.41)],.018)
    for s in (-1,1):
        for yy in (-.4,-.15,.1,.35):
            beam('ship-oar',(s*.4,y+yy,z+.15),(s*.7,y+yy-.18,z-.04),.025,DARK)
    sleeve('dragon-prow',[(0,y-.5,z+.28),(0,y-.7,z+.5),(0,y-.75,z+.72)],[(.1,.1),(.08,.08),(.1,.09)])
    ellipsoid('dragon-head',(0,y-.82,z+.76),(.1,.17,.1))

def yi():
    k.collection('SITE')
    k.rounded('plaza-foundation',0,0,6.8,5.8,.75,-.42,.42,'granite')
    for w,d,z,h in [(6.8,5.8,0,.18),(6.3,5.3,.18,.18),(5.8,4.8,.36,.16)]:
        k.rounded('plaza-step',0,0,w,d,.75,z,h,'granite')
    k.collection('PEDESTAL')
    k.rounded('lower-pedestal',0,0,3.6,3.1,.35,.52,1.45,'granite')
    # Tapered tall stone shaft, joined to a broad square crown.
    verts=[(s*w/2,t*d/2,z) for w,d,z in [(3.05,2.6,1.97),(2.65,2.3,7.35)] for s,t in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    mesh('tapered-stone-shaft',verts,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],'granite')
    # Each seam follows the taper; no floating lines off the stone face.
    for row in range(1,9):
        z=1.97+row*.6;t=(z-1.97)/5.38;w=3.05-.4*t;d=2.6-.3*t
        box('shaft-stone-joint',(0,-d/2-.006,z),(w,.012,.012),'stone-joint')
    for z0 in (2.1,3.3,4.5,5.7,6.9):
        for x in (-.7,.7):
            pts=[]
            for z in (z0,z0+.48):pts.append((x,-(2.6-.3*(z-1.97)/5.38)/2-.008,z))
            curve('shaft-vertical-joint',pts,.006,'stone-joint')
    box('stone-cap',(0,0,7.42),(2.9,2.5,.15),'granite',.03)
    box('bronze-foot-plinth',(0,0,7.57),(2.55,2.05,.15),DARK,.05)
    k.collection('BRANDING')
    # A readable Korean dedication, not an invented reproduction of the inscription.
    label('yi-dedication','충무공이순신',(0,-1.33,4.65),.31,vertical=True)
    k.collection('ORNAMENTS')
    box('turtle-ship-display-ledge',(0,-1.88,1.86),(1.85,1.65,.18),'granite',.035)
    turtle_ship()
    for x in (-2.25,2.25):
        drum=cyl('ceremonial-drum',(x,-1.1,.97),.46,.82,DARK,32)
        for z in (.62,1.32):cyl('drum-band',(x,-1.1,z),.48,.05,EDGE,32)
        for j in range(12):
            a=j*math.tau/12
            ellipsoid('drum-stud',(x+.475*math.cos(a),-1.1+.475*math.sin(a),1.22),(.035,.035,.035),EDGE)
    k.collection('FIGURE')
    for x in (-.47,.47):ellipsoid('armoured-boot',(x,-.16,7.79),(.35,.62,.2),DARK)
    loft('robe-skirt',[(0,.05,7.83,1.05,.63),(0,.09,8.15,1,.6),(0,.08,8.8,.87,.54),(0,0,9.4,.64,.43)],BODY,.1)
    loft('armour-torso',[(0,0,9.3,.66,.44),(0,0,9.8,.72,.47),(0,.02,10.32,.91,.48),(0,.04,10.48,.65,.38)],BODY,.02)
    # Central coat opening and long sculpted folds.
    for s in (-1,1):
        curve('skirt-front-fold',[(s*.12,-.47,9.25),(s*.25,-.59,8.7),(s*.52,-.64,8.05),(s*.85,-.56,7.84)],.035,EDGE)
        plate=mesh('shoulder-pauldron',[(s*.5,-.4,10.45),(s*.9,-.46,10.32),(s*1.27,-.32,10.03),(s*1.17,.26,10.07),(s*.66,.38,10.44)],[(0,1,2,3,4)],BODY)
        sol=plate.modifiers.new('Cast armour thickness','SOLIDIFY');sol.thickness=.07
        k.bevel(plate,.025,2)
        for j in range(3):
            curve('pauldron-rim',[(s*(.54+j*.13),-.47,10.4-j*.055),(s*(.96+j*.11),-.35,10.28-j*.055),(s*(1.1+j*.08),.05,10.16-j*.055)],.027)
    # Front breastplate panel with a central ridge and small cast medallion.
    curve('breastplate-outline',[(-.62,-.45,10.24),(-.55,-.51,9.66),(0,-.52,9.48),(.55,-.51,9.66),(.62,-.45,10.24)],.027)
    curve('breastplate-ridge',[(0,-.49,10.25),(0,-.53,9.64)],.024)
    ellipsoid('chest-emblem',(0,-.54,9.95),(.15,.025,.15),EDGE)
    loft('wide-armour-belt',[(0,0,9.3,.69,.47),(0,0,9.44,.7,.48)],DARK,0)
    box('belt-clasp',(0,-.49,9.37),(.25,.07,.17),EDGE,.025)
    # Layered lamellar skirt panels, clearly separated from the underlying robe.
    for s in (-1,1):
        for row in range(6):
            z=9.22-row*.16
            for col in range(4):
                x=s*(.2+col*.16+row*.025);y=-.5-.03*row+.12*(col/3)**2
                outline=[(-.085,.1),(.085,.1),(.085,-.025),(.055,-.09),(0,-.12),(-.055,-.09),(-.085,-.025)]
                n=len(outline);verts=[(x+xx,y+dy,z+zz) for dy in (0,.035) for xx,zz in outline]
                scale=mesh('lamellar-scale',verts,[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],BODY)
                k.bevel(scale,.008,1)
    sleeve('sword-arm',[(-.78,0,10.2),(-1.1,-.03,9.78),(-1.31,-.3,9.55),(-1.43,-.53,9.83)],[(.33,.32),(.29,.27),(.24,.24),(.18,.18)])
    sleeve('hip-arm',[(.83,0,10.2),(1.2,.06,9.87),(1.18,-.13,9.56),(.86,-.38,9.46)],[(.34,.33),(.32,.3),(.24,.23),(.18,.18)])
    hand('sword-hand',(-1.43,-.55,9.88),(0,0,1),False)
    hand('hip-hand',(.84,-.38,9.48),(-.7,-.1,-.5),False)
    face(10.95)
    # Helmet dome, flared neck guard and small three-prong finial.
    verts=[];n=25
    for z,cy,rx,ry in [(10.35,.1,.65,.49),(10.8,.13,.48,.38),(11.18,.05,.36,.33)]:
        for i in range(n):
            a=math.radians(-30+240*i/(n-1));verts.append((rx*math.cos(a),cy+ry*math.sin(a),z))
    guard=mesh('open-front-helmet-neck-guard',verts,[(j*n+i,j*n+i+1,(j+1)*n+i+1,(j+1)*n+i) for j in range(2) for i in range(n-1)],DARK)
    for p in guard.data.polygons:p.use_smooth=True
    sol=guard.modifiers.new('Helmet guard thickness','SOLIDIFY');sol.thickness=.04
    ellipsoid('helmet-dome',(0,.035,11.25),(.39,.36,.4))
    cyl('helmet-brow-ring',(0,.025,11.18),.4,.065,EDGE,32)
    cyl('helmet-finial',(0,.04,11.71),.065,.18,DARK,16)
    for dx in (-.1,0,.1):
        curve('helmet-crest',[(0,.04,11.79),(dx,.04,11.93),(dx*1.1,.04,12.04)],.023,DARK)
    k.collection('SWORD')
    sleeve('long-scabbard',[(-1.07,-.67,7.82),(-1.3,-.66,9.1),(-1.45,-.66,10.12)],[(.06,.05),(.095,.07),(.11,.085)],DARK)
    beam('sword-grip',(-1.45,-.66,10.12),(-1.56,-.66,11.05),.085,DARK)
    box('sword-guard',(-1.45,-.66,10.12),(.45,.26,.08),EDGE,.035)
    for i in range(9):
        z=10.22+i*.09;x=-1.45-(z-10.12)*.118
        curve('grip-binding',[(x-.075,-.7,z),(x+.075,-.7,z+.035)],.015,EDGE)
    ellipsoid('sword-pommel',(-1.56,-.66,11.08),(.12,.12,.06),EDGE)
    curve('sword-cord',[(-1.45,-.58,10),(-1.1,-.59,9.5),(-1.22,-.6,8.7),(-1.4,-.61,8.5)],.027,DARK)

def sejong():
    k.collection('SITE')
    k.rounded('plaza-foundation',0,0,8.5,6.3,.12,-.42,.42,'granite')
    for w,d,z,h in [(8.5,6.3,0,.18),(8.1,5.9,.18,.16)]:
        k.rounded('plaza-step',0,0,w,d,.12,z,h,'granite')
    k.collection('PEDESTAL')
    verts=[(s*w/2,t*d/2,z) for w,d,z in [(7.6,5.2,.34),(6.3,4.2,2.2)] for s,t in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    mesh('sloped-stone-pedestal',verts,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],'granite')
    box('pedestal-cap',(0,0,2.25),(6.5,4.35,.12),'granite',.025)
    for x in (-2.9,-1.5,1.5,2.9):
        curve('pedestal-panel-joint',[(x,-2.6,.35),(x*.83,-2.1,2.18)],.008,'stone-joint')
    k.collection('BRANDING')
    name=label('sejong-name','세 종 대 왕',(0,-2.4,1.35),.55,'inscription')
    # Plane follows the front slope of the stone pedestal.
    name.rotation_euler.x=math.pi/2-math.atan(.5/1.86)
    k.collection('THRONE')
    box('throne-platform',(0,.15,2.43),(3.7,2.8,.24),DARK,.05)
    box('throne-back',(0,.93,4.05),(3.45,.28,3.15),BODY,.06)
    box('throne-back-inset',(0,.75,4.1),(2.95,.1,2.7),DARK,.04)
    box('throne-seat',(0,.13,3.38),(3.25,2,.22),BODY,.06)
    for s in (-1,1):
        box('throne-side',(s*1.57,.12,3.15),(.25,2.1,1.25),BODY,.04)
        box('throne-armrest',(s*1.55,-.02,4.25),(.3,2.1,.18),EDGE,.05)
        for yy in (-.7,.7):box('throne-arm-support',(s*1.55,yy,3.8),(.12,.12,.9),BODY,.02)
        ellipsoid('throne-dragon-head',(s*1.62,.83,5.6),(.15,.23,.15),EDGE)
        curve('dragon-horn',[(s*1.62,.84,5.67),(s*1.78,.85,5.82),(s*1.85,.84,5.8)],.035)
        for z in (2.7,3.25,3.8,4.35,4.9,5.25):
            curve('throne-carved-scroll',[(s*1.56,.74,z),(s*1.4,.72,z+.13),(s*1.46,.71,z+.26)],.025)
    k.collection('FIGURE')
    for s in (-1,1):ellipsoid('royal-shoe',(s*.61,-1.0,2.63),(.31,.58,.17),DARK)
    loft('seated-robe',[(0,-.28,2.65,1.23,.92),(0,-.36,2.95,1.2,.86),(0,-.51,3.5,1.13,.88),(0,-.28,3.95,1.08,.89),(0,.04,4.4,.76,.52)],BODY,.09,48)
    loft('royal-torso',[(0,.03,4.18,.75,.5),(0,.05,4.65,.73,.48),(0,.06,5.32,.84,.45),(0,.07,5.55,.63,.36)],BODY,.04,40)
    # Draped folds radiate from the lap and gather between the knees.
    for s in (-1,1):
        curve('lap-drape',[(s*.6,-.47,4.45),(s*.86,-.8,4.0),(s*.6,-1.15,3.65),(s*.12,-1.12,3.3)],.037)
        curve('robe-long-fold',[(s*.88,-.7,4.05),(s*.91,-1.1,3.6),(s*1.0,-1.05,3),(s*1.15,-.88,2.68)],.035)
        curve('collar-edge',[(s*.24,-.25,5.55),(s*.45,-.4,5.35),(s*.14,-.48,4.91)],.036)
    # Circular embroidered dragon breastplate with authored cast scroll motif.
    disk=cyl('dragon-chest-roundel',(0,-.445,4.98),.34,.035,EDGE,40);disk.rotation_euler.x=math.pi/2
    pts=[]
    for i in range(45):
        t=i/44*math.tau*1.6;r=.25*(1-i/58)
        pts.append((r*math.cos(t),-.478,4.98+r*math.sin(t)))
    curve('dragon-roundel-scroll',pts,.018,DARK)
    ellipsoid('dragon-roundel-head',(.19,-.49,5.12),(.085,.025,.045),DARK)
    # Raised right hand (viewer left), supporting left hand and open book.
    sleeve('raised-sleeve',[(-.65,.02,5.4),(-1.15,-.04,5.13),(-1.62,-.12,5.38),(-1.82,-.22,5.91)],[(.4,.36),(.46,.4),(.4,.32),(.21,.19)])
    curve('raised-cuff',[(-2.02,-.36,5.85),(-1.82,-.43,5.92),(-1.62,-.35,5.9)],.045)
    hand('raised-open-hand',(-1.86,-.21,6.12),(-.35,-.2,.9),True)
    sleeve('book-sleeve',[(.67,.03,5.36),(1.13,0,5.03),(1.3,-.42,5.17),(1.21,-.86,5.46)],[(.4,.36),(.46,.4),(.37,.31),(.22,.18)])
    hand('book-hand',(1.2,-.89,5.5),(.7,-.5,.2),True,normal=(0,0,1))
    face(6.16,True)
    loft('royal-cap',[(0,.02,6.39,.35,.31),(0,.05,6.68,.34,.3),(0,.06,6.91,.24,.24)],DARK,0,32)
    ellipsoid('royal-cap-top',(0,.06,6.88),(.24,.24,.12),DARK)
    for s in (-1,1):
        wing=ellipsoid('royal-cap-wing',(s*.24,.35,6.65),(.16,.065,.19),DARK)
        wing.rotation_euler.x=-.45
    k.collection('BOOK')
    # Two sloping leaves form a readable open volume supported at the palm.
    for s in (-1,1):
        verts=[(.93,-1.35,5.68),(.93+s*.62,-1.35,5.82),(.93+s*.62,-.55,5.82),(.93,-.55,5.68)]
        cover=mesh('book-cover',verts,[(0,1,2,3)],DARK)
        sol=cover.modifiers.new('Book cover thickness','SOLIDIFY');sol.thickness=.055
        verts2=[(x,y,z+.035) for x,y,z in verts]
        mesh('open-book-pages',verts2,[(0,1,2,3)],EDGE)
        for j in range(6):
            y=-1.24+j*.105
            curve('book-engraved-line',[(.93+s*.11,y,5.75),(.93+s*.5,y,5.84)],.006,DARK)

def frame(back=False):
    scene=bpy.context.scene;cam=scene.camera
    target=Vector((0,0,5 if k.ASSET=='yi_sun_sin_statue' else 3))
    direction=Vector((.37,-1.5,.34) if not back else (-.65,1.5,.52)).normalized()
    cam.location=target+direction*45;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update();inv=cam.matrix_world.inverted()
    pts=[inv@(o.matrix_world@Vector(c)) for o in scene.objects if o.type in {'MESH','CURVE','FONT'} and o.users_collection[0].name!='STUDIO' for c in o.bound_box]
    xs,ys=[p.x for p in pts],[p.y for p in pts]
    aspect=scene.render.resolution_x/scene.render.resolution_y
    width,height=max(xs)-min(xs),max(ys)-min(ys)
    cam.data.ortho_scale=(max(width,height*aspect) if aspect>=1 else max(width/aspect,height))*1.13
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,0))
k.frame_camera=frame

def main():
    global FONT,BODY,EDGE,DARK
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    k.ASSET=args[0] if args else 'yi_sun_sin_statue'
    assert k.ASSET in ('yi_sun_sin_statue','king_sejong_statue')
    bpy.ops.wm.read_factory_settings(use_empty=True);k.palette()
    if 'logo' in k.M:bpy.data.materials.remove(k.M.pop('logo'))
    for image in list(bpy.data.images):
        if image.users==0:bpy.data.images.remove(image)
    FONT=bpy.data.fonts.load('C:/Windows/Fonts/malgunbd.ttf')
    colors=([('bronze',(.095,.13,.115),.48,.7),('bronze-edge',(.17,.2,.155),.44,.7),('bronze-dark',(.055,.075,.067),.55,.65)] if k.ASSET=='yi_sun_sin_statue' else
            [('bronze',(.46,.235,.07),.38,.75),('bronze-edge',(.63,.36,.12),.34,.75),('bronze-dark',(.29,.13,.035),.45,.7)])
    for name,c,r,m in colors+[('granite',(.6,.62,.59),.86,.05),('stone-joint',(.36,.4,.39),.9,0),('letter',(.27,.24,.14),.45,.6),('inscription',(.045,.055,.047),.9,0),('studio',(.28,.36,.35),.9,0)]:k.material(name,c,r,m)
    (yi if k.ASSET=='yi_sun_sin_statue' else sejong)()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type in {'FONT','CURVE'}:o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH')
    k.setup_stage()
    scene=bpy.context.scene;scene.render.resolution_x=1100;scene.render.resolution_y=1400
    if k.ASSET=='king_sejong_statue':scene.render.resolution_x=1400;scene.render.resolution_y=1200
    draft='--draft' in args
    k.render(k.ASSET+('_draft' if draft else '_hero'),draft=draft)
    if not draft:
        k.export_asset();k.render(k.ASSET+'_rear',back=True,draft=True)
        path=ROOT/'exports'/(k.ASSET+'.json');meta=json.loads(path.read_text())
        meta['notes']=['Static stylized bronze monument with stone pedestal; no rig or animation.','Photo-inspired likeness and game-scale proportions, not a surveyed replica.','Korean dedication is authored mesh lettering, not a transcription of the historical inscription.']
        path.write_text(json.dumps(meta,indent=2),encoding='utf-8')

if __name__=='__main__':main()
