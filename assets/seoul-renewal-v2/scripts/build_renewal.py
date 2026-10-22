"""Photo-observed Seoul miniature kit. Blender 5.x, no remote dependencies.
Usage: blender -b --python build_renewal.py -- [all|id] [--render-only]
"""
import bpy, math, random, json, sys, importlib.util
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('kit',ROOT/'scripts/kit_base.py')
k=importlib.util.module_from_spec(spec);spec.loader.exec_module(k)
k.ROOT=ROOT;k.OUT=ROOT/'exports';k.SOURCES=ROOT/'sources';k.RENDERS=ROOT/'renders'
original_collection=k.collection
def group(name):
    c=bpy.data.collections.get(name)
    if c is None:c=original_collection(name)
    k.COL=c
    return c
k.collection=group
B=k.box;C=k.cylinder;beam=k.beam;T=k.text;P=k.prism
pi=math.pi
rand=random.Random(206)
PATH_SEGMENT=0

def palette():
    colors={
      'chalk':(.64,.65,.61),'concrete':(.43,.45,.44),'pale':(.76,.72,.62),
      'stone':(.42,.43,.40),'asphalt':(.10,.13,.15),'joint':(.26,.29,.29),
      'steel':(.055,.075,.08),'silver':(.39,.46,.49),'glass':(.10,.25,.32),
      'glass2':(.23,.39,.43),'wood':(.28,.13,.054),'oak':(.49,.29,.12),
      'brick':(.35,.095,.048),'brick2':(.47,.16,.09),'brick3':(.25,.065,.04),
      'grass':(.15,.29,.085),'leaf':(.075,.20,.064),'leaf2':(.19,.34,.10),
      'water':(.035,.28,.30),'soil':(.12,.10,.067),'white':(.77,.78,.72),
      'cream':(.58,.49,.32),'blue':(.035,.24,.45),'red':(.55,.065,.065),
      'rose':(.69,.08,.23),'pink':(.8,.26,.38),'yellow':(.88,.49,.055),
      'bookblue':(.06,.18,.24),'bookred':(.38,.12,.09),'bookcream':(.70,.62,.44),
      'studio':(.14,.21,.23)}
    for n,rgb in colors.items():k.material(n,rgb,.73 if n not in ('glass','glass2','water') else .23,.5 if n in ('glass','silver','steel') else 0)
    k.material('light',(1,.78,.43),.4,emission=2)
    k.material('screen',(.13,.38,.53),.4,emission=.35)

def slab(w,d,grass=False):
    group('SITE');k.rounded('foundation',0,0,w,d,.5,-.32,.3,'stone')
    B('surface',(0,0,-.005),(w-.18,d-.18,.03),'grass' if grass else 'concrete')

def window(x,y,z,w,h):
    B('window',(x,y,z),(w,.07,h),'glass')
    for a in (-w/2,w/2):B('window-jamb',(x+a,y-.05,z),(.055,.09,h+.08),'steel')
    for a in (-h/2,h/2):B('window-rail',(x,y-.05,z+a),(w+.1,.09,.055),'steel')
    if w>1.5:B('window-center',(x,y-.06,z),(.045,.10,h),'silver')

def facade(x,y,z,w,h,n=8):
    for j in range(n):window(x-w/2+(j+.5)*w/n,y,z,w/n-.055,h)
    for zz in range(1,int(h/2)):
        B('curtain-horizontal',(x,y-.08,z-h/2+zz*2),(w,.12,.07),'silver')

def ring(name,r1,r2,z,h,mat,cx=0,cy=0,n=48):
    verts=[]
    for zz in (z,z+h):
        for r in (r1,r2):verts.extend([(cx+r*math.cos(i*2*pi/n),cy+r*math.sin(i*2*pi/n),zz) for i in range(n)])
    faces=[]
    for i in range(n):
        j=(i+1)%n
        faces +=[(i,j,n+j,n+i),(2*n+i,3*n+i,3*n+j,2*n+j),
                  (i,2*n+i,2*n+j,j),(n+i,n+j,3*n+j,3*n+i)]
    return k.mesh(name,verts,faces,mat)

def sphere(name,loc,scale,mat,sub=1):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub,radius=1,location=loc)
    o=k.link(bpy.context.object,name,mat);o.scale=scale
    for p in o.data.polygons:p.use_smooth=True
    return o

def tree(x,y,h=4,palm=False):
    group('PLANTING');C('trunk',(x,y,h*.37),.12,h*.74,'wood',9,.07)
    if palm:
        for i in range(8):
            a=i*pi/4;cx=x+math.cos(a)*1.4;cy=y+math.sin(a)*1.4
            leaf=sphere('palm-frond',((x+cx)/2,(y+cy)/2,h-.3),(.9,.18,.11),'leaf',1);leaf.rotation_euler.z=a
            beam('palm-stem',(x,y,h),(cx,cy,h-.6),.035,'leaf')
    else:
        sphere('canopy',(x,y,h*.83),(h*.32,h*.30,h*.38),'leaf',2)
        sphere('canopy-light',(x+.3,y-.2,h*.93),(h*.23,h*.23,h*.27),'leaf2',1)

def bench(x,y,angle=0):
    group('FURNITURE')
    for dy in (-.22,-.07,.08,.23):B('bench-slat',(x,y+dy,.55),(1.8,.12,.09),'oak',.015)
    B('bench-back',(x,y+.32,.96),(1.8,.09,.65),'wood',.02)
    for xx in (-.65,.65):B('bench-leg',(x+xx,y,.27),(.10,.50,.52),'steel')

def table(x,y,w=2,d=.9,z=.84):
    B('tabletop',(x,y,z),(w,d,.10),'oak',.025)
    for xx in (-w*.38,w*.38):
        for yy in (-d*.35,d*.35):B('table-leg',(x+xx,y+yy,z*.48),(.07,.07,z),'steel')

def chair(x,y,mat='wood',rot=0):
    B('seat',(x,y,.49),(.48,.48,.10),mat,.035)
    B('chair-back',(x,y+.21,.82),(.48,.08,.6),mat,.03)
    for xx in (-.18,.18):
        for yy in (-.18,.18):B('chair-leg',(x+xx,y+yy,.24),(.045,.045,.48),'steel')

def sign(body,x,y,z,w,mat='steel',size=.5):
    group('SIGNAGE');B('signboard',(x,y,z),(w,.12,size*1.9),mat,.025)
    T('sign-'+body,body,(x,y-.075,z-size*.32),size,'white',maxwidth=w*.87)

def path(points,width=2,mat='pale',z=.035):
    global PATH_SEGMENT
    for (x,y),(xx,yy) in zip(points,points[1:]):
        dx=xx-x;dy=yy-y;l=math.hypot(dx,dy);nx=-dy/l*width/2;ny=dx/l*width/2
        PATH_SEGMENT+=1
        P('path',[(x+nx,y+ny),(x-nx,y-ny),(xx-nx,yy-ny),(xx+nx,yy+ny)],z+PATH_SEGMENT*.0015,.04,mat)

def stairs(x,y,w,count=10,run=.28,rise=.17):
    for i in range(count):B('stair',(x,y+i*run,(i+1)*rise/2),(w,run+.01,(i+1)*rise),'concrete')

def brickwall(x,y,z,w,h):
    B('brick-core',(x,y,z),(w,.24,h),'brick')
    for row in range(int(h/.42)):
        for j in range(int(w/.84)):
            xx=x-w/2+.42+j*.84+(row%2)*.30
            if xx<x+w/2-.25:B('brick-face',(xx,y-.13,z-h/2+.21+row*.42),(.77,.045,.35),rand.choice(['brick','brick2','brick3']))

def room(w,d,h=4,mat='chalk'):
    group('ARCHITECTURE');slab(w,d);group('ARCHITECTURE')
    B('back-wall',(0,d/2,h/2),(w,.22,h),mat)
    B('left-wall',(-w/2,0,h/2),(.22,d,h),mat)
    B('right-cutaway',(w/2,0,.5),(.22,d,1),mat)
    B('floor-finish',(0,0,.025),(w-.15,d-.15,.04),'pale')
    group('LIGHTING')
    for x in (-w*.25,w*.25):B('suspended-light',(x,0,h),(.10,d*.7,.07),'light')
    group('FURNITURE')

def coex(interior):
    if interior:
        room(24,19,9)
        group('LIBRARY')
        for x,y,w in [(-7,5,5),(7,5,5)]:
            k.rounded('rounded-bookcase',x,y,w,3,1,0,8.5,'wood',8)
            for z in range(11):
                B('shelf',(x,y-1.54,.4+z*.71),(w-.2,.3,.09),'oak')
                for j in range(13):
                    hh=rand.uniform(.32,.51)
                    B('book-spine',(x-w/2+.28+j*(w-.5)/13,y-1.58,.47+z*.71+hh/2),(.20,.13,hh),rand.choice(['bookred','bookblue','bookcream']))
        group('MEZZANINE');B('upper-gallery',(0,8,4.25),(23,3,.28),'pale')
        for x in range(-11,12):beam('gallery-post',(x,6.4,4.4),(x,6.4,5.35),.035,'steel')
        beam('gallery-rail',(-11.5,6.4,5.35),(11.5,6.4,5.35),.045,'steel')
        stairs(-10.55,-3.1,1.7,25,.40,.17)
        group('FURNITURE')
        for x in (-4,4):
            for y in (-4,0):
                table(x,y,3,1.1)
                for dx in (-1,0,1):chair(x+dx,y-.9)
        sign('STARFIELD LIBRARY',0,9.3,7.4,9,'wood',.65)
        group('SKYLIGHT_RIBS')
        for x in range(-10,11,4):beam('roof-grid',(x,-7,9.6),(x,8,9.6),.055,'silver')
        for y in range(-7,9,4):beam('roof-grid',(-11,y,9.6),(11,y,9.6),.055,'silver')
        return
    slab(31,22);group('BUILDING')
    B('exhibition-wing',(0,3,3.3),(27,12,6.6),'silver',.10)
    for x in (-10,10):facade(x,-3.05,3.3,7,5.7,5)
    C('rotunda',(0,-2,5),6.1,10,'glass',64)
    for i in range(56):
        a=2*pi*i/56;x=6.15*math.cos(a);y=-2+6.15*math.sin(a)
        beam('curtain-rib',(x,y,.1),(x,y,10),.045,'silver')
    for z in (2,4,6,8,10):ring('curtain-band',6.13,6.2,z,.06,'silver',cy=-2)
    C('roof-cap',(0,-2,10.25),6.8,.35,'silver',64)
    for x in (-7,7):
        P('canopy',[(x-3,-9),(x+3,-9),(x+2,-5),(x-2,-5)],2.5,.20,'steel')
        beam('angled-column',(x,-8,0),(x+1,-6,2.5),.16,'silver')
    facade(0,-8.2,1.35,6,2.5,4);sign('COEX',0,-8.32,3.3,5,'steel',.7)
    group('SITE');stairs(0,-10.2,12,4,.35,.12)
    for x in (-13,13):tree(x,-5,3)

def artscenter(interior):
    if interior:
        room(22,20,6,'cream');group('AUDITORIUM')
        B('stage',(0,7,.55),(12,4,1.05),'wood',.05)
        for x in (-7,7):B('stage-curtain',(x,8,3.4),(1,1,5.5),'red',.1)
        B('proscenium',(0,8,6),(15,.7,.8),'wood')
        for row in range(5):
            y=3-row*1.35
            for x in [-7,-6,-5,-4,-3,3,4,5,6,7]:
                B('velvet-seat',(x,y,.5),(.73,.7,.22),'red',.09)
                B('velvet-back',(x,y-.3,.9),(.73,.16,.8),'red',.09)
                C('seat-base',(x,y,.22),.13,.4,'steel',8)
        group('LOBBY');B('ticket-counter',(-6,-7,.65),(6,1.1,1.3),'oak',.05)
        for x in (-8,-6,-4):B('ticket-screen',(x,-7,1.6),(.7,.13,.5),'screen')
        for x in (-9,9):C('lobby-column',(x,-6,3),.3,6,'pale',20)
        sign('SEOUL ARTS CENTER',0,9.7,4.8,11,'wood',.65)
        return
    slab(30,25);group('BUILDING')
    C('round-base',(0,1,2),10.6,4,'pale',64)
    C('upper-glazing',(0,1,5.1),9.5,2.3,'glass',64)
    for i in range(40):
        a=2*pi*i/40;C('colonnade',(9.9*math.cos(a),1+9.9*math.sin(a),5.15),.17,2.5,'pale',12)
    C('gat-eave',(0,1,6.5),11.3,.45,'wood',64)
    C('gat-roof',(0,1,6.95),11.3,.5,'cream',64,9.1)
    C('gat-crown',(0,1,8.3),3.7,2.2,'wood',48,3.0)
    for i in range(48):
        a=2*pi*i/48;beam('roof-radial',(3.2*math.cos(a),1+3.2*math.sin(a),7.2),(10.9*math.cos(a),1+10.9*math.sin(a),6.8),.025,'oak')
    facade(0,-9.5,1.8,10,2.5,8);stairs(0,-11.8,16,5,.35,.14)
    sign('SEOUL ARTS CENTER',0,-9.7,3.25,12,'cream',.58)
    for x in (-12.5,12.5):tree(x,3,3.6)

def gimpo(interior):
    if interior:
        room(28,18,5.5);group('CHECK_IN')
        for i in range(8):
            x=-10.5+i*3;B('counter',(x,5,.6),(2.5,1.1,1.2),'chalk',.06)
            B('belt',(x+.75,4.3,.45),(.8,2,.25),'steel')
            B('monitor',(x-.5,4.8,1.55),(.65,.12,.45),'screen')
            sign(f'{i+1:02d}',x,5,3.1,2,'blue',.45)
        group('FURNITURE')
        for x in (-9,-5,5,9):
            for y in (-5,-2):
                for j in range(3):chair(x+(j-1)*.62,y,'blue')
        for x in range(-10,11,2):
            C('queue-post',(x,1,.5),.035,1,'steel',8)
            if x<10:beam('queue-belt',(x,1,.85),(x+2,1,.85),.035,'blue')
        sign('DEPARTURES   >   GATES 1 - 12',0,8.8,4.4,18,'steel',.62)
        group('ROOF_TRUSS')
        for x in range(-12,13,4):beam('ceiling-truss',(x,-7,5.3),(x,8,5.3),.08,'silver')
        return
    slab(39,22);group('BUILDING');B('terminal-core',(0,2,3.5),(34,11,7),'chalk',.05)
    facade(0,-3.6,3.5,33,6.1,22)
    for x in range(-16,17,4):
        beam('slanted-front-column',(x,-6,0),(x,-4,7.8),.15,'silver')
    verts=[(-18,-5,8.5),(0,-5,6.9),(18,-5,8.5),(-18,8,7.9),(0,8,6.3),(18,8,7.9)]
    roof=k.mesh('wing-roof',verts,[(0,1,4,3),(1,2,5,4)],'silver');m=roof.modifiers.new('roof-thickness','SOLIDIFY');m.thickness=.22
    B('arrival-canopy',(0,-5.4,2.75),(35,3.7,.20),'chalk',.06)
    for x in range(-16,17,4):C('canopy-column',(x,-6.6,1.35),.08,2.7,'steel',10)
    group('ROAD');B('pickup-lane',(0,-9,.04),(38,3.2,.05),'asphalt')
    for x in range(-16,18,4):B('lane-marking',(x,-9,.075),(1.7,.08,.015),'yellow')
    sign('GIMPO AIRPORT',0,-3.85,6,16,'blue',.85)

def greenhouse_shell(full=True):
    group('GREENHOUSE');n=48
    for i in range(n):
        a=i*2*pi/n;b=(i+1)*2*pi/n
        x,y=12*math.cos(a),9*math.sin(a);xx,yy=12*math.cos(b),9*math.sin(b)
        top=5.9+.45*math.cos(a*6);top2=5.9+.45*math.cos(b*6)
        if full:k.mesh('wall-pane',[(x,y,0),(xx,yy,0),(xx,yy,top2),(x,y,top)],[(0,1,2,3)],'glass2')
        beam('perimeter-rib',(x,y,0),(x,y,top),.055,'chalk')
        beam('rim',(x,y,top),(xx,yy,top2),.10,'white')
        if full:
            k.mesh('dish-pane',[(x,y,top),(xx,yy,top2),(.8*math.cos(b),.6*math.sin(b),4.6),(.8*math.cos(a),.6*math.sin(a),4.6)],[(0,1,2,3)],'glass2')
        if i%2==0:beam('dish-rib',(x,y,top),(.8*math.cos(a),.6*math.sin(a),4.6),.055,'white')
        if i%6==0:
            beam('branch-support',(x*.91,y*.91,0),(x,y,top),.16,'chalk')
        if full:
            for z in (1.1,3.1):
                beam('diamond-grid',(x,y,z),(xx,yy,z+1.8),.035,'silver')
                beam('diamond-grid',(xx,yy,z),(x,y,z+1.8),.035,'silver')
    if full:
        cap=C('central-skylight',(0,0,4.61),.81,.08,'glass2',48);cap.scale.y=.75
        for f in (.3,.55,.8):
            for i in range(n):
                a=i*2*pi/n;b=(i+1)*2*pi/n
                beam('roof-cross-grid',((.8+11.2*f)*math.cos(a),(.6+8.4*f)*math.sin(a),4.6+(1.3+.45*math.cos(a*6))*f),((.8+11.2*f)*math.cos(b),(.6+8.4*f)*math.sin(b),4.6+(1.3+.45*math.cos(b*6))*f),.025,'white')

def botanic(interior):
    slab(29,24,True);greenhouse_shell(not interior)
    if interior:
        group('PATHS');ring('circular-walk',5.6,7.1,.04,.07,'pale',n=64)
        path([(0,-11),(0,-6),(4,-3),(5,0),(4,4),(0,7)],2)
        group('LANDSCAPE');k.rounded('lagoon',-3,1,6,6,2.4,.04,.08,'water')
        for x,y in [(-8,2),(-7,5),(7,3),(8,-2),(-3,6),(3,4),(-8,-4)]:tree(x,y,rand.uniform(3.1,4.4),True)
        for x,y in [(2,0),(7,5),(-7,-2)]:
            C('raised-planter',(x,y,.2),1.5,.4,'pale',24)
            for j in range(5):sphere('shrub',(x+rand.uniform(-.8,.8),y+rand.uniform(-.8,.8),.65),(.5,.5,.5),'leaf',1)
        for x in (-4,4):bench(x,-7.6)
        sign('TROPICAL GARDEN',0,8.5,2.1,6,'wood',.4)
    else:
        group('ENTRY');B('entrance',(0,-9.3,1.3),(5,2,2.6),'chalk',.08);facade(0,-10.35,1.3,4,2.3,3)
        sign('SEOUL BOTANIC PARK',0,-10.45,2.5,7,'steel',.4)
        path([(0,-12),(0,-10)],3)
        for x in (-12.7,12.7):tree(x,4,3)

def roof_gable(x,y,w,d,z,rise,mat='steel'):
    v=[(x-w/2,y-d/2,z),(x+w/2,y-d/2,z),(x,y-d/2,z+rise),(x-w/2,y+d/2,z),(x+w/2,y+d/2,z),(x,y+d/2,z+rise)]
    o=k.mesh('gable-roof',v,[(0,2,5,3),(2,1,4,5)],mat);m=o.modifiers.new('roof-thickness','SOLIDIFY');m.thickness=.12
    return o

def seongsu(interior):
    if interior:
        room(16,18,4.5,'brick');group('STRUCTURE')
        for y in (-6,-1,4,8):
            beam('tie',(-8,y,4.5),(8,y,4.5),.075,'steel')
            beam('rafter',(-8,y,4.5),(0,y,7),.085,'steel');beam('rafter',(0,y,7),(8,y,4.5),.085,'steel')
            for x in (-6,-3,0,3,6):beam('web',(x,y,4.5),(x+1.3,y,6.6-abs(x)/3),.045,'steel')
        group('CAFE');B('bar-counter',(-5,3,.6),(3.4,6,1.2),'wood',.04);B('stone-bar-top',(-5,3,1.25),(3.6,6.2,.15),'chalk',.03)
        B('espresso-machine',(-5,4,1.64),(1.3,.65,.65),'silver',.07)
        for x,y in [(2,4),(2,0),(2,-4)]:
            table(x,y,5,1.1)
            for dx in (-1.6,0,1.6):chair(x+dx,y-.9);chair(x+dx,y+.9)
        tree(-5,-5,4)
        sign('WAREHOUSE COFFEE',0,8.8,3.6,10,'steel',.55)
        return
    slab(24,20);group('ARCHITECTURE')
    B('warehouse',(0,1,2.6),(17,12,5.2),'brick')
    brickwall(0,-5.15,2.6,17,5.2)
    P('gable-front',[(-8.5,-5.04),(8.5,-5.04),(8.5,-4.9),(-8.5,-4.9)],5.2,.05,'brick')
    k.mesh('brick-gable',[(-8.5,-5.18,5.2),(8.5,-5.18,5.2),(0,-5.18,8.1)],[(0,1,2)],'brick')
    roof_gable(0,1,18,13,5.25,3)
    for x in (-5,5):window(x,-5.31,3.0,3,2.8)
    window(0,-5.34,1.7,3.5,3.3);window(0,-5.32,5.8,3,1.1)
    sign('WAREHOUSE COFFEE',0,-5.5,4.35,8,'steel',.52)
    group('DETAILS');B('entrance-canopy',(0,-6,3.65),(4,1.5,.12),'steel')
    for x in (-9,9):C('rain-pipe',(x,-4.8,2.7),.075,5.4,'silver',10)
    for x in (-7,7):bench(x,-7.2);tree(x,8,4)

def myeongdong(interior):
    if interior:
        room(15,16,3.5);group('RETAIL')
        for x in (-6,6):
            for z in (.5,1.1,1.7,2.3):
                B('wall-shelf',(x,3,z),(1.2,9,.08),'chalk')
                for y in range(-1,8):
                    for dx in (-.3,.3):C('product-bottle',(x+dx,y,z+.18),.10,.3,rand.choice(['pink','white','blue']),8)
        for y in (-2,2,6):
            B('display-island',(0,y,.55),(3,1.3,1.1),'pale',.06)
            for x in (-.8,0,.8):B('product',(x,y,1.25),(.4,.4,.3),'rose',.02)
        B('cash-desk',(4,-5,.6),(3,1.3,1.2),'pink',.05)
        sign('MYEONG BEAUTY',0,7.8,2.8,10,'rose',.6);return
    slab(26,23);group('STREET');B('pedestrian-street',(0,-2,.03),(4.7,21,.06),'pale')
    for side in (-1,1):
        for i in range(3):
            x=side*7;y=-7+i*6;h=[8.7,11,7][i]
            group('SHOP_BLOCKS');B('shop-block',(x,y,h/2),(8,5.5,h),['chalk','brick','cream'][i],.06)
            # Fronts face the viewer; side-facing display panels distinguish the lane.
            for zz in (1.5,4.5,6.7):facade(x,y-2.8,zz,6.5,2.0,4)
            B('side-display',(x-side*4.05,y,2),(.1,4.6,3),'glass')
            B('awning',(x,y-3.3,2.7),(7,1.2,.16),['rose','blue','yellow'][i])
            sign(['SEOUL BEAUTY','CITY STYLE','NOODLE BAR'][i],x,y-2.95,3.2,7,['rose','steel','red'][i],.43)
            sign(['BEAUTY','STYLE','FOOD'][i],x-side*3.5,y-3.25,h-1.2,2,['rose','blue','red'][i],.28)
    group('STREET')
    for y in (-8,-2,4):
        for x in (-2.9,2.9):C('bollard',(x,y,.48),.12,.9,'steel',10)
    sign('MYEONGDONG',0,8.7,3,4.3,'steel',.37)

def boutique(interior):
    if interior:
        room(13,13,3.8);group('RETAIL')
        for x in (-4.4,4.4):
            for yy in (-2,3):
                for y in (yy-1.5,yy+1.5):beam('rack-upright',(x,y,0),(x,y,2.05),.035,'steel')
                beam('rack-rail',(x,yy-1.5,2.05),(x,yy+1.5,2.05),.035,'steel')
                for j in range(8):
                    y=yy-1.25+j*.35
                    beam('hanger',(x-.28,y,1.8),(x,y,2),.016,'oak');beam('hanger',(x,y,2),(x+.28,y,1.8),.016,'oak')
                    B('garment',(x,y,1.32),(.66,.09,.94),rand.choice(['cream','blue','white','bookred']),.06)
        for y in (-2,2):
            B('display-plinth',(0,y,.45),(2.6,1.3,.9),'pale',.05)
            for x in (-.7,.2):B('folded-knit',(x,y,.98),(.65,.55,.15),'oak',.025)
        B('checkout',(3,-5,.6),(2.4,1,1.2),'wood',.03)
        for x in (-3,0,3):B('fitting-curtain',(x,5.5,1.3),(2.4,.13,2.6),'cream',.04)
        sign('ATELIER 26',0,6.3,3.1,7,'steel',.6);return
    slab(19,16);group('ARCHITECTURE');B('shop-shell',(0,1,3.3),(14,10,6.6),'chalk',.08)
    facade(0,-4.08,1.7,12.5,3.1,5);facade(0,-4.09,4.9,12.5,2.1,5)
    B('belt-course',(0,-4.25,3.65),(14.5,.4,.55),'chalk')
    B('entry-canopy',(0,-4.9,3.4),(7,1.7,.17),'steel',.03)
    sign('ATELIER 26',0,-4.48,3.75,8,'chalk',.58)
    for x in (-6,6):tree(x,-6,2.7)

def myhome(interior):
    if interior:
        room(15,14,3.4);group('LIVING')
        B('rug',(-3,0,.065),(6,5,.035),'cream',.04)
        B('sofa-base',(-4,1,.45),(4,1.2,.7),'chalk',.15)
        B('sofa-back',(-4,1.5,.95),(4,.25,.9),'chalk',.1)
        for x in (-5.3,-4,-2.7):B('sofa-cushion',(x,.9,.85),(1.2,.85,.20),'white',.10)
        table(-4,-1.2,2.5,1.1,.5)
        B('media-console',(-4,-4,.4),(4,.6,.8),'wood',.03);B('tv',(-4,-4.2,1.4),(2.5,.10,1.3),'steel',.03)
        group('KITCHEN')
        for x in (2,3.5,5):
            B('kitchen-cabinet',(x,5.7,.5),(1.45,1.1,1),'chalk',.02)
            B('upper-cabinet',(x,6,2.3),(1.45,.6,1.1),'oak',.02)
        B('countertop',(3.5,5.7,1.05),(4.7,1.2,.10),'stone')
        B('island',(3.5,3,.55),(3.6,1.3,1.1),'wood',.03)
        table(3.5,-1,3,1.5)
        for x in (2.5,4.5):chair(x,-2.1);chair(x,.1)
        group('COURTYARD');B('garden-bed',(-5,5,.2),(3.8,2.8,.4),'soil');tree(-5,5,3)
        window(-5,3.5,1.7,4.2,3.2)
        return
    slab(22,21,True);group('ARCHITECTURE')
    for x,y,w,d in [(-6,1,5,13),(6,1,5,13),(0,5,8,5)]:
        B('courtyard-wing',(x,y,2),(w,d,4),'chalk',.06)
        roof_gable(x,y,w+.35,d+.45,4,1.15)
        facade(x,y-d/2-.07,1.9,w-.6,3,3)
    group('COURTYARD');B('timber-deck',(0,0,.12),(7,8,.22),'oak')
    for x in range(-3,4):B('deck-seam',(x,0,.24),(.025,8,.01),'wood')
    B('central-garden',(0,1,.3),(3.2,3.2,.35),'soil',.08);tree(0,1,3.4)
    path([(0,-10),(0,-4)],2,'stone')
    for x in (-9.4,9.4):B('privacy-wall',(x,0,.7),(.25,16,1.4),'pale')

def seoulforest(interior=False):
    slab(30,23,True);group('LANDSCAPE')
    k.rounded('pond',5,2,11,10,4,.02,.08,'water',12)
    path([(-15,-5),(-7,-5),(-2,-1),(4,-1),(10,-4),(15,-4)],2.4)
    path([(-7,-11),(-7,-5),(-7,6),(-2,10)],2.2)
    group('BOARDWALK');B('bridge',(5,-1,.30),(12,2.3,.20),'wood')
    for x in range(0,12):B('plank',(x-.5,-1,.42),(.88,2.3,.08),'oak')
    for x in (0,3,6,9,11):
        for y in (-2.1,.1):beam('bridge-post',(x,y,.4),(x,y,1.3),.055,'wood')
    for y in (-2.1,.1):beam('bridge-rail',(0,y,1.3),(11,y,1.3),.065,'wood')
    for x,y in [(-12,-8),(-11,0),(-11,5),(-5,7),(-1,8),(5,9),(12,7),(12,-8),(-2,-8)]:tree(x,y,rand.uniform(3.5,5.3))
    for x,y in [(-9,-3),(-5,3),(3,-6)]:bench(x,y)
    sign('SEOUL FOREST',-9,-10,1.2,6,'wood',.5)

def childrenpark(interior=False):
    slab(28,24,True);group('PATHS');path([(0,-12),(0,0),(0,11)],3.6);path([(-13,0),(13,0)],3)
    group('CAROUSEL');cx=-6;cy=3
    C('carousel-deck',(cx,cy,.35),4.5,.65,'cream',48)
    C('center-column',(cx,cy,2.4),.65,4.4,'rose',24)
    C('carousel-roof',(cx,cy,4.6),4.9,1.3,'cream',48,.7)
    for i in range(12):
        a=i*pi/6;x=cx+3.5*math.cos(a);y=cy+3.5*math.sin(a)
        C('carousel-pole',(x,y,2.4),.045,3.7,'yellow',10)
        sphere('horse-body',(x,y,1.45),(.68,.22,.3),'white',1)
        sphere('horse-neck',(x+.42,y,1.78),(.18,.19,.42),'white',1)
        sphere('horse-head',(x+.52,y,2.05),(.3,.18,.16),'white',1)
        for xx in (-.4,.4):beam('horse-leg',(x+xx,y,1.4),(x+xx-.15,y,.9),.07,'white')
        sphere('roof-medallion',(cx+4.7*math.cos(a),cy+4.7*math.sin(a),4.2),(.22,.22,.24),'rose',1)
    group('PLAYGROUND');B('rubber-pad',(7,3,.05),(9,9,.09),'blue',.12)
    for x in (4.5,8.5):
        for y in (1,5):C('play-post',(x,y,1.6),.10,3.2,'yellow',10)
    B('play-platform',(6.5,3,1.7),(4.4,4.3,.2),'oak')
    roof_gable(6.5,3,5,4.8,3.3,1,'red')
    ramp=B('slide',(7,-.5,1),(1.1,5,.16),'yellow',.12);ramp.rotation_euler.x=.32
    for y in (1,5):beam('safety-bar',(4.5,y,2.5),(8.5,y,2.5),.055,'white')
    group('ENTRY')
    for x in (-3,3):C('entry-pillar',(x,-9,1.8),.25,3.6,'blue',16)
    sign('CHILDRENS PARK',0,-9,3.4,8,'blue',.55)
    for x,y in [(-11,-7),(11,-7),(-11,9),(10,9)]:tree(x,y,3.8)

def rosepark(interior=False):
    slab(18,32,True);group('PATHS');path([(0,-16),(0,16)],3.7,'pale')
    group('ROSE_PERGOLA')
    for y in range(-12,13,4):
        for x in (-2.4,2.4):beam('pergola-post',(x,y,0),(x,y,2.3),.07,'wood')
        for j in range(16):
            a=j*pi/16;b=(j+1)*pi/16
            beam('arch',(2.4*math.cos(a),y,2.3+1.25*math.sin(a)),(2.4*math.cos(b),y,2.3+1.25*math.sin(b)),.065,'wood')
        for j in range(13):
            a=j*pi/12;x=2.4*math.cos(a);z=2.3+1.25*math.sin(a)
            sphere('rose-vine',(x,y,z),(.38,.55,.35),'leaf',1)
            sphere('rose-bloom',(x+.08,y-.12,z+.22),(.18,.2,.16),rand.choice(['rose','pink']),1)
    for x in (-2.4,2.4):beam('pergola-longitudinal',(x,-12,2.3),(x,12,2.3),.055,'wood')
    group('FLOWER_BEDS')
    for x in (-5.5,5.5):
        B('raised-bed',(x,0,.18),(3,26,.36),'stone',.1)
        for y in range(-12,13,2):
            sphere('rose-bush',(x,y,.65),(1.2,.85,.55),'leaf2',1)
            for dx in (-.6,0,.6):sphere('rose-bloom',(x+dx,y-.1,1.02),(.24,.26,.23),rand.choice(['rose','pink']),1)
    sign('SEOUL ROSE GARDEN',0,-14.4,1.1,5.4,'wood',.38)

def olympic(interior=False):
    slab(34,28);group('PLAZA')
    for x in range(-16,17,2):B('paving-line',(x,0,.023),(.025,27,.015),'joint')
    for y in range(-13,14,2):B('paving-line',(0,y,.024),(33,.025,.015),'joint')
    group('PEACE_GATE')
    for x in (-3.8,3.8):
        B('gate-pier',(x,3,5),(1.8,3.3,10),'pale',.06)
        for z in range(1,10):B('pier-band',(x,1.32,z),(1.9,.06,.045),'stone')
        for dx in (-.52,.52):B('pier-slot',(x+dx,1.28,5),(.12,.07,8.6),'steel')
    # A pair of swept slabs, their underside colored in abstract bands.
    for side in (-1,1):
        verts=[(side*3,1,10.4),(side*15,1,12),(side*15,6,12),(side*3,6,10.4),
               (side*3,1,9.7),(side*15,1,11.45),(side*15,6,11.45),(side*3,6,9.7)]
        k.mesh('wing-slab',verts,[(0,1,2,3),(4,7,6,5),(0,4,5,1),(3,2,6,7),(0,3,7,4),(1,5,6,2)],'pale')
        for i in range(6):
            x=side*(4+i*1.7);z=9.7+(abs(x)-3)*1.75/12
            o=B('underside-color',(x,1.05,z+.04),(1.65,.07,.45),['red','blue','yellow','steel','rose','blue'][i]);o.rotation_euler.y=-side*.13
    B('connecting-lintel',(0,3,9.8),(6.2,2,.45),'pale')
    for x in (-2,-1,0,1,2):
        # Original geometric ring ornaments, no downloaded logo texture.
        o=ring('ring-ornament',.43,.53,0,.08,['blue','yellow','steel','grass','red'][x+2],n=24)
        o.rotation_euler.x=pi/2;o.location=(x,1.85,9.8)
    group('FLAME');C('brazier',(0,3,.8),.9,.45,'steel',24,.6);sphere('flame',(0,3,1.3),(.17,.17,.45),'yellow',1)
    group('FLAGS')
    for side in (-1,1):
        for y in (-8,-4,0,4,8):
            x=side*14;C('flagpole',(x,y,2.5),.04,5,'silver',8)
            B('flag',(x+.45,y,4.6),(.9,.04,.55),'white')
    for x in (-11,11):
        for y in (-10,10):tree(x,y,3.8)
    sign('WORLD PEACE GATE',0,1.1,.5,7,'stone',.4)

BUILDERS={'coex':coex,'artscenter':artscenter,'gimpo':gimpo,'botanic':botanic,
          'seongsu':seongsu,'myeongdong':myeongdong,'boutique':boutique,'myhome':myhome,
          'seoulforest':seoulforest,'childrenpark':childrenpark,'rosepark':rosepark,'olympic':olympic}
INTERIORS=list(BUILDERS)[:8]
ALL=[x+s for x in BUILDERS for s in (['_exterior','_interior'] if x in INTERIORS else ['_exterior'])]

def frame(back=False):
    scene=bpy.context.scene;cam=scene.camera
    pts=[o.matrix_world@Vector(c) for o in scene.objects if o.type in {'MESH','FONT'} and o.users_collection[0].name!='STUDIO' for c in o.bound_box]
    low=Vector([min(p[i] for p in pts) for i in range(3)]);high=Vector([max(p[i] for p in pts) for i in range(3)])
    target=(low+high)/2
    direction=Vector((.8,-1.2,1.1 if '_interior' in k.ASSET else .8)).normalized()
    cam.location=target+direction*90;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update();inv=cam.matrix_world.inverted();local=[inv@p for p in pts]
    xx=[p.x for p in local];yy=[p.y for p in local];aspect=scene.render.resolution_x/scene.render.resolution_y
    cam.data.ortho_scale=max(max(xx)-min(xx),(max(yy)-min(yy))*aspect)*1.12
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((max(xx)+min(xx))/2,(max(yy)+min(yy))/2,0))
k.frame_camera=frame

def run(asset,render_only=False):
    global PATH_SEGMENT
    PATH_SEGMENT=0;k.ASSET=asset;rand.seed(206)
    if render_only:bpy.ops.wm.open_mainfile(filepath=str(k.SOURCES/(asset+'.blend')))
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True);k.M.clear();palette()
        ident,mode=asset.rsplit('_',1);BUILDERS[ident](mode=='interior')
        k.setup_stage();scene=bpy.context.scene
        scene.render.resolution_x=1000;scene.render.resolution_y=800
        k.export_asset()
        report=json.loads((k.OUT/(asset+'.json')).read_text())
        report.update({'legacy_id':ident,'variant':mode,'notes':['Photo-informed game interpretation, not surveyed architecture.','Cutaway interior; collision/navigation/runtime lighting not included.' if mode=='interior' else 'Full exterior or outdoor site; interior is a separate asset.'],'reference_log':'references/search-log.json'})
        (k.OUT/(asset+'.json')).write_text(json.dumps(report,indent=2),encoding='utf-8')
    scene=bpy.context.scene;scene.render.resolution_x=1000;scene.render.resolution_y=800;scene.render.resolution_percentage=100
    scene.cycles.samples=16;scene.cycles.max_bounces=4;frame()
    scene.render.filepath=str(k.RENDERS/(asset+'.png'));bpy.ops.render.render(write_still=True)
    print('DONE',asset,flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['all']
    for asset in (ALL if args[0]=='all' else [args[0]]):run(asset,'--render-only' in args)
