"""Unbranded reference-inspired hatchback. Blender 5.2 CLI; all dimensions in m."""
import bpy
import bmesh
import math
import json
import sys
import importlib.util
from pathlib import Path
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT.parent / 'seoul-buildings' / 'scripts' / 'build_assets.py'
spec = importlib.util.spec_from_file_location('building_helpers', KIT)
k = importlib.util.module_from_spec(spec)
spec.loader.exec_module(k)
ASSET = 'compact_hatchback'
for folder in ('sources', 'exports', 'renders', 'reports', 'logs', 'packages'):
    (ROOT / folder).mkdir(parents=True, exist_ok=True)
k.ASSET = ASSET
box, mesh = k.box, k.mesh
PI = math.pi
GROUPS = {}
LIGHTS = {}
WHEELS = {}


def empty(name, location=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None)
    k.COL.objects.link(o)
    o.location = location
    o.parent = parent
    o.empty_display_size = .14
    return o


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def bevel(o, w=.015, n=3):
    return k.bevel(o, w, n)


def tube(name, points, radius, mat, cyclic=False):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions = '3D'
    data.resolution_u = 1
    data.bevel_depth = radius
    data.bevel_resolution = 2
    spline = data.splines.new('POLY')
    spline.points.add(len(points)-1)
    for p, co in zip(spline.points, points):
        p.co = (*co, 1)
    spline.use_cyclic_u = cyclic
    o = bpy.data.objects.new('GEO-'+name, data)
    k.COL.objects.link(o)
    data.materials.append(k.M[mat])
    return o


def panel(name, pts, mat, thickness=.006, edge=.008):
    o = mesh(name, pts, [tuple(range(len(pts)))], mat)
    if thickness:
        mod = o.modifiers.new('Panel thickness', 'SOLIDIFY')
        mod.thickness = thickness
    if edge:
        bevel(o, edge, 3)
    return o


def group(name):
    c = k.collection(name)
    GROUPS[name] = c
    return c


def palette():
    for name, col, rough, metal in [
        ('Ivory_Paint', (.79,.755,.645), .24, .28),
        ('Glass_Tint', (.018,.036,.043), .105, .48),
        ('Rubber', (.014,.018,.021), .68, 0),
        ('Tread', (.024,.029,.031), .8, 0),
        ('Black_Gloss', (.012,.017,.020), .22, .3),
        ('Panel_Gap', (.045,.047,.043), .48, .15),
        ('Wheel_Graphite', (.055,.063,.073), .22, .85),
        ('Alloy', (.56,.64,.68), .19, .92),
        ('Brake_Disc', (.20,.23,.25), .43, .78),
        ('Reflector', (.12,.16,.18), .13, .75),
        ('Rear_Reflector', (.32,.004,.008), .20, .25),
        ('Plate', (.78,.81,.78), .42, .15),
        ('Studio', (.20,.255,.27), .9, 0),
    ]:
        k.material(name, col, rough, metal)
    paint=k.M['Ivory_Paint'].node_tree.nodes['Principled BSDF']
    paint.inputs['Coat Weight'].default_value=.42
    paint.inputs['Coat Roughness'].default_value=.18
    for side in ('L','R'):
        for kind,col in [('Headlight',(.70,.85,1)),('DRL',(.82,.94,1)),
                         ('Tail',(.48,.004,.009)),('Brake',(.62,.006,.01)),
                         ('Indicator_Front',(1,.22,.012)),('Indicator_Rear',(1,.22,.012)),
                         ('Reverse',(.8,.86,.87))]:
            name=f'{kind}_{side}'
            k.material(name,col,.19,.25)
            p=k.M[name].node_tree.nodes['Principled BSDF']
            p.inputs['Emission Color'].default_value=(*col,1)
            p.inputs['Emission Strength'].default_value=0
            LIGHTS[name]={'node':'Light_'+name,'material':'MAT-'+name,'default_emission':0}
    for kind,col in [('Tail_Center',(.48,.004,.009)),('Brake_Center',(.62,.006,.01))]:
        k.material(kind,col,.19,.25)
        p=k.M[kind].node_tree.nodes['Principled BSDF']
        p.inputs['Emission Color'].default_value=(*col,1)
        LIGHTS[kind]={'node':'Light_'+kind,'material':'MAT-'+kind,'default_emission':0}


def make_body():
    group('Body')
    # Longitudinal sections with curved shoulders and tucked-in bumper ends.
    sections=[(-1.82,.65,.90),(-1.77,.75,.947),(-1.62,.795,.975),
              (-1.35,.812,1.015),(-1.05,.815,1.035),(-.72,.81,1.04),
              (-.2,.81,1.025),(.4,.818,1.04),(.95,.826,1.08),
              (1.35,.82,1.12),(1.65,.78,1.10),(1.78,.72,1.12)]
    verts=[]
    for y,w,z in sections:
        verts += [(-w*.87,y,.24),(-w,y,.36),(-w,y,z-.09),(-w*.91,y,z),
                  (0,y,z+.025),(w*.91,y,z),(w,y,z-.09),(w,y,.36),(w*.87,y,.24),(0,y,.235)]
    n=10
    faces=[tuple(range(n-1,-1,-1))]
    for j in range(len(sections)-1):
        for i in range(n):
            faces.append((j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i))
    faces.append(tuple((len(sections)-1)*n+i for i in range(n)))
    body=mesh('continuous_body_shell',verts,faces,'Ivory_Paint')
    # Real wheel arch openings, not wheels laid over a closed box.
    for y in (-1.14,1.16):
        bpy.ops.mesh.primitive_cylinder_add(vertices=64,radius=.334,depth=2.4,location=(0,y,.292),rotation=(0,PI/2,0))
        cutter=bpy.context.object
        bpy.context.view_layer.objects.active=body
        mod=body.modifiers.new('Wheel arch opening','BOOLEAN')
        mod.operation='DIFFERENCE';mod.solver='EXACT';mod.object=cutter
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(cutter,do_unlink=True)
    bevel(body,.035,4)
    body.modifiers.new('Weighted body normals','WEIGHTED_NORMAL')
    # Cabin with a sloping windshield and a short rear quarter.
    sec=[(-1.055,.742,1.045),(-.98,.735,1.12),(-.45,.645,1.50),
         (-.30,.64,1.535),(.30,.65,1.55),(.78,.66,1.52),
         (1.10,.68,1.39),(1.48,.735,1.115)]
    vs=[]
    for y,w,z in sec:
        vs += [(-.775,y,1.005),(-w,y,z-.026),(-w*.7,y,z+.012),(0,y,z+.032),
               (w*.7,y,z+.012),(w,y,z-.026),(.775,y,1.005)]
    fs=[tuple(range(6,-1,-1))]
    for j in range(len(sec)-1):
        for i in range(7):
            fs.append((j*7+i,j*7+(i+1)%7,(j+1)*7+(i+1)%7,(j+1)*7+i))
    fs.append(tuple((len(sec)-1)*7+i for i in range(7)))
    cabin=mesh('cabin_and_roof',vs,fs,'Ivory_Paint');bevel(cabin,.018,3)
    cabin.modifiers.new('Cabin normals','WEIGHTED_NORMAL')
    box('undertray',(0,0,.246),(1.25,2.0,.055),'Black_Gloss',.025)
    for s in (-1,1):
        # Lower rocker between the arches and character line under the doors.
        box('rocker',(s*.797,.02,.29),(.05,1.58,.07),'Ivory_Paint',.018)
        tube('rocker_shadow',[(s*.82,-.77,.34),(s*.823,.75,.34)],.007,'Panel_Gap')
        for y in (-1.14,1.16):
            pts=[(s*.818,y+.337*math.cos(t),.292+.337*math.sin(t)) for t in [i*PI/36 for i in range(37)]]
            tube('painted_arch_lip',pts,.012,'Ivory_Paint')
            pts2=[(s*.798,y+.328*math.cos(t),.292+.328*math.sin(t)) for t in [i*PI/36 for i in range(37)]]
            tube('arch_inner',pts2,.011,'Rubber')
    # Panel seams follow the front/rear doors and the wheel cutout.
    def body_x(y,z):
        a,b=next(((a,b) for a,b in zip(sections,sections[1:]) if a[0]<=y<=b[0]),(sections[-2],sections[-1]))
        t=(y-a[0])/(b[0]-a[0]);w=a[1]+t*(b[1]-a[1]);top=a[2]+t*(b[2]-a[2])
        return w*(1-.09*max(0,min(1,(z-(top-.09))/.09)))+.003
    for s in (-1,1):
        for pts in [[(-.84,1.015),(-.81,.88),(-.78,.58),(-.72,.39),(-.62,.365),(.18,.365),(.22,.40),(.24,1.02)],
                    [(.24,1.02),(.24,.42),(.32,.365),(.65,.365),(.76,.48),(.82,.67),(1.08,.82),(1.22,1.08)]]:
            conform=[]
            for a,b in zip(pts,pts[1:]):
                for step in range(10):
                    t=step/10;y=a[0]+(b[0]-a[0])*t;z=a[1]+(b[1]-a[1])*t
                    conform.append((s*body_x(y,z),y,z))
            y,z=pts[-1];conform.append((s*body_x(y,z),y,z))
            tube('door_panel_gap',conform,.0027,'Panel_Gap')
        for y,z in [(.04,.958),(.88,1.008)]:
            box('handle_pocket',(s*body_x(y,z),y,z),(.012,.165,.035),'Panel_Gap',.012)
            box('door_handle',(s*(body_x(y,z)+.014),y-.006,z+.006),(.032,.145,.025),'Ivory_Paint',.011)
        # Mirror stalk and painted shell.
        tube('mirror_stalk',[(s*.742,-.85,1.075),(s*.885,-.89,1.095)],.025,'Black_Gloss')
        box('mirror_shell',(s*.922,-.85,1.105),(.18,.19,.10),'Ivory_Paint',.04)
        box('mirror_face',(s*.925,-.745,1.108),(.135,.012,.065),'Reflector',.022)
    # Fuel filler on the right rear quarter.
    pts=[(-.828,1.26+.095*math.cos(t),.905+.09*math.sin(t)) for t in [i*2*PI/48 for i in range(48)]]
    tube('fuel_door_outline',pts,.0035,'Panel_Gap',True)
    box('rear_spoiler',(0,1.05,1.455),(1.33,.21,.057),'Ivory_Paint',.026)
    # Rear bumper and blank registration panels, deliberately no text.
    box('rear_lower_valance',(0,1.755,.345),(1.24,.062,.16),'Black_Gloss',.04)
    box('front_plate_mount',(0,-1.878,.49),(.52,.025,.145),'Black_Gloss',.014)
    box('front_blank_plate',(0,-1.896,.495),(.45,.009,.102),'Plate',.009)
    box('rear_plate_mount',(0,1.792,.61),(.53,.026,.16),'Panel_Gap',.016)
    box('rear_blank_plate',(0,1.81,.615),(.46,.01,.11),'Plate',.008)
    tube('tailgate_seam',[(-.61,1.78,1.09),(-.61,1.793,.75),(-.51,1.797,.735),(.51,1.797,.735),(.61,1.793,.75),(.61,1.78,1.09)],.004,'Panel_Gap')
    box('tailgate_handle',(0,1.805,.785),(.17,.016,.023),'Black_Gloss',.008)
    # Subtle bonnet creases.
    for s in (-1,1):
        tube('bonnet_seam',[(s*.60,-1.73,.963),(s*.56,-1.38,1.021),(s*.57,-1.05,1.045)],.0027,'Panel_Gap')
    box('roof_antenna',(0,.91,1.53),(.065,.14,.085),'Ivory_Paint',.025)


def glazing():
    group('Glazing')
    # Front window uses a gently convex grid over the cabin surface.
    vs=[];fs=[]
    for j in range(7):
        t=j/6
        for i in range(13):
            u=-1+2*i/12
            w=.679*(1-t)+.586*t
            vs.append((u*w,-1.015+.542*t-.015*(1-u*u),1.102+.391*t+.023*(1-u*u)))
    for j in range(6):
        for i in range(12):
            a=j*13+i;fs.append((a,a+1,a+14,a+13))
    smooth(mesh('windshield',vs,fs,'Glass_Tint'))
    for s in (-1,1):
        # Two broad panes, slim black B pillar, painted C pillar.
        def sidepts(yz):
            return [(s*(.785-(z-1.035)*.278),y,z) for y,z in yz]
        panel('front_door_glass',sidepts([(-.936,1.075),(-.412,1.466),(-.02,1.493),(.07,1.075)]),'Glass_Tint')
        panel('rear_door_glass',sidepts([(.139,1.075),(.053,1.492),(.64,1.481),(.87,1.388),(.98,1.085)]),'Glass_Tint')
        panel('rear_quarter_glass',sidepts([(1.025,1.09),(.91,1.37),(1.23,1.15),(1.30,1.095)]),'Glass_Tint')
        panel('B_pillar',sidepts([(.067,1.065),(-.02,1.509),(.055,1.509),(.145,1.065)]),'Black_Gloss')
        tube('window_lower_seal',sidepts([(-.95,1.068),(.15,1.068),(1.31,1.088)]),.012,'Black_Gloss')
        tube('rear_window_divider',sidepts([(.88,1.395),(1.002,1.078)]),.014,'Black_Gloss')
    # Dark rear windshield and wiper.
    rear_vertices=[];rear_faces=[]
    for row in range(8):
        t=row/7;y=1.12+.315*t
        q=(y-1.10)/.38;w=.68+.055*q;z=1.39-.275*q
        for col in range(13):
            x=(-1+col/6)*(.61+.05*t);u=abs(x)/w
            crown=.032-.02*(u/.7) if u<=.7 else .012-.038*((u-.7)/.3)
            rear_vertices.append((x,y,z+crown+.007))
    for row in range(7):
        for col in range(12):
            a=row*13+col;rear_faces.append((a,a+1,a+14,a+13))
    smooth(mesh('rear_window',rear_vertices,rear_faces,'Glass_Tint'))
    tube('rear_wiper',[(-.37,1.412,1.189),(.10,1.412,1.201),(.15,1.418,1.195)],.009,'Black_Gloss')
    for x in (-.31,.27):
        tube('front_wiper',[(x-.22,-1.029,1.124),(x+.19,-1.035,1.126)],.009,'Black_Gloss')
    def roof_point(x,y):
        if y<=.3:
            t=(y+.3)/.6;z=1.535+.015*t;w=.64+.01*t
        else:
            t=(y-.3)/.48;z=1.55-.03*t;w=.65+.01*t
        u=abs(x)/w
        crown=.032-.02*u/.7 if u<=.7 else .012-.038*(u-.7)/.3
        return (x,y,z+crown+.007)
    roof_vertices=[roof_point(-.43+col*.86/12,-.21+row*.72/6) for row in range(7) for col in range(13)]
    roof_faces=[]
    for row in range(6):
        for col in range(12):
            a=row*13+col;roof_faces.append((a,a+1,a+14,a+13))
    smooth(mesh('sunroof_glass',roof_vertices,roof_faces,'Glass_Tint'))
    for y in (-.21,.51):
        tube('sunroof_seal',[roof_point(-.43+i*.86/12,y) for i in range(13)],.005,'Black_Gloss')
    for x in (-.43,.43):
        tube('sunroof_seal',[roof_point(x,-.21+i*.72/6) for i in range(7)],.005,'Black_Gloss')


def fascia():
    group('Fascia')
    # Wide lower trapezoidal grille with black side recesses.
    panel('lower_grille',[(-.55,-1.831,.35),(.55,-1.831,.35),(.51,-1.84,.625),(-.51,-1.84,.625)],'Black_Gloss',.02,.03)
    tube('grille_edge',[(-.56,-1.847,.34),(.56,-1.847,.34),(.52,-1.85,.635),(-.52,-1.85,.635)],.013,'Wheel_Graphite',True)
    for j in range(4):
        box('grille_horizontal',(0,-1.863,.37+j*.064),(1.0,.008,.008),'Wheel_Graphite',.002)
    for x in [-.46+i*.077 for i in range(13)]:
        box('grille_vertical',(x,-1.866,.48),(.007,.012,.22),'Wheel_Graphite',.001)
    tube('upper_black_strip',[(-.71,-1.785,.925),(-.45,-1.815,.886),(0,-1.824,.878),(.45,-1.815,.886),(.71,-1.785,.925)],.031,'Black_Gloss')
    for s in (-1,1):
        panel('headlamp_housing',[(s*.565,-1.874,.90),(s*.763,-1.806,.925),(s*.735,-1.85,.66),(s*.64,-1.884,.62)],'Black_Gloss',.018,.012)
        panel('bumper_side_intake',[(s*.63,-1.79,.31),(s*.73,-1.73,.34),(s*.742,-1.76,.58),(s*.663,-1.808,.60)],'Black_Gloss',.015,.02)
        # Small rear reflectors, non-emissive and separate from functional lamps.
        box('rear_reflector_housing',(s*.673,1.789,.49),(.068,.034,.24),'Black_Gloss',.021)
        box('rear_reflector',(s*.675,1.812,.50),(.024,.018,.17),'Rear_Reflector',.008)


def lights():
    for s,side in [(1,'L'),(-1,'R')]:
        group('Light_Headlight_'+side)
        for i in range(3):
            box('projector_'+side,(s*(.68-i*.01),-1.894,.685+i*.055),(.064,.016,.034),'Headlight_'+side,.01)
        group('Light_DRL_'+side)
        tube('daylight_'+side,[(s*.405,-1.853,.89),(s*.59,-1.898,.918),(s*.735,-1.836,.94),(s*.72,-1.874,.69)],.012,'DRL_'+side)
        group('Light_Indicator_Front_'+side)
        box('front_indicator_'+side,(s*.68,-1.831,.61),(.076,.016,.024),'Indicator_Front_'+side,.006)
        group('Light_Tail_'+side)
        tube('rear_tail_'+side,[(s*.64,1.67,1.15),(s*.744,1.713,1.055),(s*.735,1.786,.88),(s*.70,1.802,.82)],.027,'Tail_'+side)
        group('Light_Brake_'+side)
        box('brake_lens_'+side,(s*.695,1.795,.948),(.06,.018,.12),'Brake_'+side,.015)
        group('Light_Indicator_Rear_'+side)
        box('rear_indicator_'+side,(s*.69,1.805,.855),(.055,.017,.038),'Indicator_Rear_'+side,.009)
        group('Light_Reverse_'+side)
        box('reverse_lens_'+side,(s*.675,1.828,.39),(.048,.024,.05),'Reverse_'+side,.009)
    group('Light_Tail_Center')
    tube('rear_connecting_bar',[(-.67,1.67,1.15),(-.48,1.69,1.144),(0,1.70,1.14),(.48,1.69,1.144),(.67,1.67,1.15)],.012,'Tail_Center')
    group('Light_Brake_Center')
    box('high_stop_lamp',(0,1.165,1.388),(.36,.018,.025),'Brake_Center',.01)


def lathe_x(name, profile, mat, n=64):
    v=[]
    for x,r in profile:
        v += [(x,math.cos(2*PI*i/n)*r,math.sin(2*PI*i/n)*r) for i in range(n)]
    f=[]
    for j in range(len(profile)-1):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n;f.append((a,b,b+n,a+n))
    return smooth(mesh(name,v,f,mat))


def wheel(s,y,code):
    group('Wheel_'+code)
    # Geometry local to the axle, local X is spin axis. Tire is a closed radial profile.
    profile=[(-.095,.205),(-.106,.235),(-.094,.271),(-.065,.289),(.065,.289),(.094,.271),(.106,.235),(.095,.205),(-.095,.205)]
    lathe_x('tire_'+code,profile,'Rubber',64)
    # Recessed circumferential tread grooves and evenly spaced shoulder blocks.
    for dx in (-.039,0,.039):
        lathe_x('tread_rib_'+code,[(dx-.006,.2885),(dx-.004,.291),(dx+.004,.291),(dx+.006,.2885)],'Tread',64)
    for i in range(44):
        a=2*PI*i/44
        pts=[(xx,.29*math.cos(a+off),.29*math.sin(a+off)) for xx,off in [(-.078,-.025),(-.05,0),(.05,.022),(.078,.045)]]
        tube('tread_sipe_'+code,pts,.0018,'Rubber')
    # Both inner and outer rim faces are finished, not single-sided discs.
    lathe_x('rim_barrel_'+code,[(-.09,.175),(-.09,.21),(.09,.21),(.105,.198),(.105,.177),(-.09,.175)],'Wheel_Graphite',64)
    for face in (-1,1):
        x=face*.107
        lathe_x('polished_rim_'+code,[(x-face*.006,.193),(x,.207),(x+face*.003,.207),(x+face*.004,.195)],'Alloy',64)
        disc=k.cylinder('brake_disc_'+code,(face*.068,0,0),.153,.012,'Brake_Disc',48)
        disc.rotation_euler.y=PI/2
        for j in range(5):
            a=j*2*PI/5
            # Broad swept spokes with an inset graphite cutout.
            yz=[(.040,a-.40),(.084,a-.32),(.199,a+.18),(.201,a+.45),(.132,a+.30),(.055,a+.30)]
            pts=[(x,r*math.cos(t),r*math.sin(t)) for r,t in yz]
            panel('machined_spoke_'+code,pts,'Alloy',.014,.004)
            yz2=[(.083,a-.18),(.17,a+.19),(.18,a+.28),(.12,a+.12)]
            panel('spoke_inlay_'+code,[(x+face*.009,r*math.cos(t),r*math.sin(t)) for r,t in yz2],'Wheel_Graphite',.001,.001)
        hub=k.cylinder('blank_hub_'+code,(face*.12,0,0),.058,.018,'Wheel_Graphite',40);hub.rotation_euler.y=PI/2
        cap=k.cylinder('unmarked_cap_'+code,(face*.132,0,0),.037,.005,'Alloy',32);cap.rotation_euler.y=PI/2
        for j in range(5):
            a=2*PI*j/5
            bolt=k.cylinder('lug_'+code,(face*.133,.047*math.cos(a),.047*math.sin(a)),.007,.008,'Alloy',8);bolt.rotation_euler.y=PI/2
    WHEELS[code]={'center_blender':[s*.738,y,.292],'radius_m':.291,'spin_node':'Wheel_'+code,
                  'steer_node':('Steer_'+code if code.startswith('F') else None)}


def hierarchy():
    k.collection('CONTROLS')
    root=empty('Vehicle_Root')
    root['front']='Blender -Y / glTF +Z'
    root['brand']='none'
    root['units']='meters'
    for name,c in GROUPS.items():
        if name.startswith('Wheel_'):
            code=name[-2:];d=WHEELS[code]
            if d['steer_node']:
                steer=empty(d['steer_node'],d['center_blender'],root)
                node=empty(name,(0,0,0),steer)
            else:
                node=empty(name,d['center_blender'],root)
            node['spin_axis']='X';node['radius_m']=d['radius_m']
            for o in list(c.objects):
                o.parent=node
        else:
            node=empty(name,parent=root)
            for o in list(c.objects):
                o.parent=node
    return root


def stage():
    k.collection('STUDIO')
    box('studio_floor',(0,0,-.052),(200,200,.1),'Studio')
    sc=bpy.context.scene
    sc.render.engine='CYCLES';sc.cycles.samples=48;sc.cycles.use_denoising=True
    sc.cycles.max_bounces=6
    sc.world=bpy.data.worlds.new('Studio environment');sc.world.use_nodes=True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value=(.50,.63,.75,1)
    sc.world.node_tree.nodes['Background'].inputs[1].default_value=.38
    for name,pos,power,size,col in [('key',(3,-4,6),520,4,(1,.91,.77)),('fill',(-4,-1,3),350,3,(.74,.86,1)),('rim',(1,4,4),650,3,(1,1,1))]:
        d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size;d.color=col
        o=bpy.data.objects.new('LGT-'+name,d);k.COL.objects.link(o);o.location=pos
        o.rotation_euler=(Vector((0,0,.7))-o.location).to_track_quat('-Z','Y').to_euler()
    cam=bpy.data.objects.new('CAM-review',bpy.data.cameras.new('CAM-review'));k.COL.objects.link(cam)
    sc.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=5.0
    sc.render.resolution_x=1280;sc.render.resolution_y=960
    sc.render.image_settings.file_format='PNG';sc.view_settings.view_transform='AgX'
    sc.unit_settings.system='METRIC';sc.unit_settings.scale_length=1


def render(view, draft=False):
    sc=bpy.context.scene;cam=sc.camera
    directions={'hero':(4,-6,3.1),'rear':(-4,6,2.7),'side':(6,0,1.25),'lights':(4,-6,2.8)}
    target=Vector((0,0,.73));cam.location=target+Vector(directions[view])
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.ortho_scale=4.75 if view!='side' else 4.55
    sc.render.resolution_percentage=50 if draft else 100
    sc.cycles.samples=12 if draft else 24
    sc.render.filepath=str(ROOT/'renders'/f'{ASSET}_{view}{"_draft" if draft else ""}.png')
    bpy.ops.render.render(write_still=True)
    print('RENDER_OK',sc.render.filepath,flush=True)


def export(root):
    bpy.context.scene.render.resolution_percentage=100
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources'/f'{ASSET}.blend'))
    # Duplicate semantic groups into compact meshes, preserving each parent frame.
    dep=bpy.context.evaluated_depsgraph_get()
    duplicates=[]
    for name,c in GROUPS.items():
        members=[];parent=bpy.data.objects[name]
        for src in list(c.objects):
            ev=src.evaluated_get(dep)
            data=bpy.data.meshes.new_from_object(ev,depsgraph=dep)
            data.transform(parent.matrix_world.inverted() @ src.matrix_world)
            ob=bpy.data.objects.new('export-part',data);bpy.context.scene.collection.objects.link(ob)
            ob.parent=parent;ob.matrix_parent_inverse=Matrix.Identity(4)
            members.append(ob)
        bpy.ops.object.select_all(action='DESELECT')
        for o in members:o.select_set(True)
        bpy.context.view_layer.objects.active=members[0]
        if len(members)>1:bpy.ops.object.join()
        ob=members[0];ob.name='GEO_'+name
        bm=bmesh.new();bm.from_mesh(ob.data)
        bmesh.ops.triangulate(bm,faces=list(bm.faces))
        # Remove sub-pixel bevel slivers before float32 glTF roundtrip.
        bad=[f for f in bm.faces if f.calc_area()<1e-9 or min(e.calc_length() for e in f.edges)<1e-6]
        if bad:bmesh.ops.delete(bm,geom=bad,context='FACES_ONLY')
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(ob.data);bm.free()
        duplicates.append(ob)
    bpy.ops.object.select_all(action='DESELECT')
    for o in duplicates:o.select_set(True)
    for o in bpy.data.collections['CONTROLS'].objects:o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'exports'/f'{ASSET}.glb'),export_format='GLB',
        use_selection=True,export_apply=True,export_animations=False,export_cameras=False,
        export_lights=False,export_yup=True,export_extras=True)
    bpy.context.view_layer.update()
    bounds=[o.matrix_world@Vector(p) for o in duplicates for p in o.bound_box]
    info={'asset':ASSET,'blender':bpy.app.version_string,'triangles':sum(len(o.data.polygons) for o in duplicates),
          'render_meshes':len(duplicates),'glb_bytes':(ROOT/'exports'/f'{ASSET}.glb').stat().st_size,
          'dimensions_blender_xyz_m':[round(max(p[i] for p in bounds)-min(p[i] for p in bounds),3) for i in range(3)],
          'units':'meters','origin':'center XY, ground Z=0','front_blender':'-Y','front_glb':'+Z','up_glb':'+Y',
          'spin_axis_local':'X','steering_axis_glb':'Y','wheel_forward_spin_glb':'positive X for motion +Z',
          'wheels':WHEELS,'lights':LIGHTS,'branding':'none','animation_clips':[],
          'notes':['Reference-inspired stylized geometry, not manufacturer CAD.',
                   'Rigid wheel and light nodes ready for runtime control. No baked driving or physics.',
                   'Opaque tinted windows; no playable cabin. Emissive lenses do not replace engine spotlights.']}
    (ROOT/'exports'/f'{ASSET}.json').write_text(json.dumps(info,indent=2),encoding='utf-8')
    for o in duplicates:bpy.data.objects.remove(o,do_unlink=True)
    print('EXPORT_OK',json.dumps(info),flush=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    palette();make_body();glazing();fascia();lights()
    for s,side in [(1,'L'),(-1,'R')]:
        for y,axle in [(-1.14,'F'),(1.16,'R')]:wheel(s,y,axle+side)
    root=hierarchy();stage()
    bpy.context.view_layer.update()
    draft='--draft' in sys.argv
    if draft:
        render('hero',True)
        render('rear',True)
        render('side',True)
        bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'sources'/f'{ASSET}_draft.blend'))
        return
    # Export before slower review renders so a separate process can validate the GLB.
    target=Vector((0,0,.73))
    bpy.context.scene.camera.location=target+Vector((4,-6,3.1))
    bpy.context.scene.camera.rotation_euler=(target-bpy.context.scene.camera.location).to_track_quat('-Z','Y').to_euler()
    export(root)
    if '--rear-update' not in sys.argv:
        render('hero')
    render('rear')
    if '--rear-update' not in sys.argv:
        render('side')
    for name in LIGHTS:
        if name.startswith(('Headlight','DRL','Tail')):
            k.M[name].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=4
    bpy.context.scene.world.node_tree.nodes['Background'].inputs[1].default_value=.10
    render('lights')


if __name__=='__main__':main()
