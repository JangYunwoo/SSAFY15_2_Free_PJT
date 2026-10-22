"""Remaining inventory categories; photo-observed architecture and interiors."""
import sys,math,bpy,json,shutil
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_renewal as a
from build_renewal import B,C,P,T,beam,group,slab,window,facade,ring,sphere,tree,bench,table,chair,sign,path,stairs,brickwall,room,roof_gable,k,pi,rand,ROOT

def ellipse_ring(name,rx,ry,inside,z,h,mat,cx=0,cy=0):
    o=ring(name,inside,1,z,h,mat,n=64);o.scale=(rx,ry,1);o.location=(cx,cy,0);return o

def dome(name,rx,ry,z,h,mat,n=48,levels=12):
    v=[]
    for j in range(levels+1):
        angle=(j/levels)*pi/2;r=max(.001,math.cos(angle))
        v.extend([(rx*r*math.cos(i*2*pi/n),ry*r*math.sin(i*2*pi/n),z+h*math.sin(angle)) for i in range(n)])
    f=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(levels) for i in range(n)]
    o=k.mesh(name,v,f,mat)
    for p in o.data.polygons:p.use_smooth=True
    return o

def panorama(kind):
    slab(19,17);group('PANORAMA')
    r=7.5
    for i in range(25):
        t=pi*i/24
        x=r*math.cos(t);y=r*math.sin(t)
        beam('window-mullion',(x,y,0),(x,y,4.5),.055,'steel')
        if i<24:
            tt=pi*(i+1)/24;xx=r*math.cos(tt);yy=r*math.sin(tt)
            k.mesh('sky-glazing',[(x,y,0),(xx,yy,0),(xx,yy,4.5),(x,y,4.5)],[(0,1,2,3)],'glass2')
            beam('top-rail',(x,y,4.5),(xx,yy,4.5),.09,'chalk')
    B('lift-core',(0,-4,1.7),(5,2.2,3.4),'chalk',.1)
    for x in (-1.2,1.2):window(x,-5.15,1.4,1.8,2.7)
    for x,y in [(-5,1),(0,4),(5,1)]:
        group('VIEWING');C('scope-post',(x,y,.7),.08,1.4,'steel',10)
        beam('telescope',(x,y-.3,1.5),(x,y+.35,1.7),.13,'silver')
        if kind=='b63':B('gallery-display',(x,y-1,1.1),(1.4,.3,2.2),'blue',.04)
    if kind=='lotte':B('glass-floor',(0,2,.03),(5,3,.05),'glass')
    else:
        for x in (-4,4):bench(x,-1)
    sign({'namsan':'N SEOUL TOWER','b63':'63 SKY GALLERY','lotte':'SEOUL SKY'}[kind],0,-5.2,3.2,6,'steel',.4)

def namsan(interior):
    if interior:return panorama('namsan')
    slab(22,22,True);group('TOWER')
    C('terrace',(0,0,.7),6.5,1.4,'stone',48)
    C('tower-shaft',(0,0,10),.85,20,'chalk',32,.7)
    for z,r,h in [(20,3.3,.6),(21.2,3.4,1.7),(22.4,3.1,.55),(23.3,2.7,1.2),(24.2,2.5,.5)]:C('observation-pod',(0,0,z),r,h,'glass' if h>1 else 'silver',48)
    for i in range(32):
        t=i*pi/16;beam('pod-grid',(3.42*math.cos(t),3.42*math.sin(t),20.4),(3.42*math.cos(t),3.42*math.sin(t),22),.035,'silver')
    C('mast',(0,0,28.6),.32,8,'white',16,.06)
    for z in (26,28,30):C('mast-red-band',(0,0,z),.34,.65,'red',16)
    group('PODIUM');B('visitor-building',(0,-1,1.6),(10,7,3.2),'chalk',.06);facade(0,-4.55,1.5,9,2.6,6)
    path([(0,-11),(0,-5)],3)
    for x,y in [(-8,-6),(8,-6),(-7,6),(7,6)]:tree(x,y,4)
    sign('N SEOUL TOWER',0,-4.7,3.1,8,'steel',.4)

def museum(interior):
    if interior:
        room(20,26,7,'pale');group('GALLERY')
        for x in (-8,8):
            B('gallery-mezzanine',(x,1,3.5),(3,23,.25),'pale')
            for y in range(-10,12,4):B('gallery-pillar',(x,y,3.5),(.5,.5,7),'pale')
            for y in range(-10,12,3):B('exhibit-plinth',(x,y,.4),(1.3,1.3,.8),'stone',.03);C('vase',(x,y,1.1),.25,.65,'cream',20,.15)
        for j in range(6):
            w=3-j*.32;B('pagoda-body',(0,4,.6+j*.63),(w*.65,w*.65,.55),'stone')
            B('pagoda-eave',(0,4,.9+j*.63),(w,w,.12),'concrete',.03)
        sign('NATIONAL MUSEUM',0,12.8,5.5,12,'stone',.6);return
    slab(37,23);group('BUILDING')
    for x in (-11,11):B('museum-wing',(x,2,4),(15,12,8),'pale',.04)
    B('central-lintel',(0,2,7.8),(8,12.04,1.2),'pale')
    facade(-11,-4.05,2.1,12,3,8);facade(11,-4.05,2.1,12,3,8)
    for x in (-17,-14,-11,-8,-5,5,8,11,14,17):B('stone-joint',(x,-4.11,5),(.025,.02,5.5),'stone')
    stairs(0,-7,11,8,.34,.15);group('SITE');k.rounded('reflection-pool',0,-9.5,27,4,1,.02,.06,'water')
    B('entry-bridge',(0,-9.5,.14),(4,4.2,.18),'pale')
    sign('NATIONAL MUSEUM OF KOREA',11,-4.2,6.5,13,'pale',.4)

def stadium(kind,interior):
    slab(35,30);group('STADIUM')
    for j in range(6):ellipse_ring('seating-bowl',15-j*.8,12-j*.62,.945,3-j*.48,.4,'red' if kind=='worldcup' else ('blue' if j%2 else 'rose'))
    # Seat divisions read as raked grandstands without thousands of separate chairs.
    for i in range(48):
        t=2*pi*i/48;beam('aisle',(10.2*math.cos(t),8.1*math.sin(t),.7),(15*math.cos(t),12*math.sin(t),3.2),.08,'concrete')
    group('FIELD');B('turf',(0,0,.07),(18,14,.10),'grass')
    if kind=='worldcup':
        for x in (-8,8):B('sideline',(x,0,.14),(.06,12,.015),'white')
        for y in (-6,6):B('endline',(0,y,.14),(16,.06,.015),'white')
        B('halfway',(0,0,.14),(16,.05,.015),'white');ring('center-circle',1.95,2,.14,.015,'white')
        for y in (-6,6):
            for x in (-1.7,1.7):beam('goalpost',(x,y,.1),(x,y,1.3),.045,'white')
            beam('crossbar',(-1.7,y,1.3),(1.7,y,1.3),.045,'white')
    else:
        dirt=B('diamond',(0,-1,.14),(7,7,.04),'oak');dirt.rotation_euler.z=pi/4
        for x,y in [(0,-5.95),(-4.95,-1),(4.95,-1),(0,3.95)]:B('base',(x,y,.18),(.35,.35,.04),'white')
    group('STRUCTURE')
    if not interior:
        ellipse_ring('stadium-envelope',16,13,.955,0,4.4,'chalk')
        for i in range(40):
            t=2*pi*i/40;beam('outer-column',(16*math.cos(t),13*math.sin(t),0),(16.5*math.cos(t),13.5*math.sin(t),5),.13,'silver')
        if kind=='gocheok':dome('closed-dome',16.5,13.5,4.4,5.4,'silver')
        elif kind=='worldcup':
            for i in range(48):
                t=i*pi/24;tt=(i+1)*pi/24;outer=6.8+(i%2)*.6
                k.mesh('canopy-panel',[(17*math.cos(t),14*math.sin(t),outer),(17*math.cos(tt),14*math.sin(tt),6.8+((i+1)%2)*.6),(10*math.cos(tt),8*math.sin(tt),5.8),(10*math.cos(t),8*math.sin(t),5.8)],[(0,1,2,3)],'white')
                if i%4==0:beam('mast',(17*math.cos(t),14*math.sin(t),0),(17*math.cos(t),14*math.sin(t),9),.08,'silver')
        else:ellipse_ring('upper-rim',16.3,13.3,.82,4.3,.25,'pale')
        sign({'worldcup':'SEOUL WORLD CUP','gocheok':'GOCHEOK SKY DOME','ballpark':'JAMSIL BASEBALL'}[kind],0,-13.3,3.2,13,'blue',.55)
    group('SCOREBOARD');B('scoreboard',(0,10,6),(6,.4,3),'steel',.05);sign('SEOUL   0 : 0',0,9.75,6,5,'screen',.4)

def apartments(interior):
    if interior:
        room(16,13,3.4);group('APARTMENT')
        facade(0,6.3,1.8,14,2.9,7)
        B('l-sofa',(-4,1,.4),(5,1.2,.7),'cream',.15);B('chaise',(-6,-.9,.4),(1.2,2.6,.7),'cream',.15)
        B('sofa-back',(-4,1.5,.9),(5,.25,.9),'cream',.1);table(-3,-1,2.5,1.3,.5)
        B('media-cabinet',(-4,-4,.3),(5,.6,.6),'oak');B('television',(-4,-4.1,1.35),(3,.12,1.7),'steel',.04)
        for y in (-1,1,3):B('kitchen-unit',(6,y,.5),(1.3,1.95,1),'chalk')
        table(3,0,2.5,1.4)
        for x in (2.2,3.8):chair(x,-1.1)
        return
    slab(29,23,True)
    for x,y,w,h in [(-7,2,9,17),(7,4,9,21),(0,-6,12,10)]:
        group('APARTMENTS');B('apartment-block',(x,y,h/2),(w,4,h),'chalk')
        for z in range(2,int(h),2):
            for dx in (-w*.33,0,w*.33):window(x+dx,y-2.05,z,w*.25,1.5)
            B('balcony-band',(x,y-2.17,z-.8),(w,.3,.13),'pale')
        B('side-core',(x+w/2-.5,y,h/2),(1.1,4.1,h+.4),'cream')
    for x in (-12,12):tree(x,-6,3.4)
    path([(-14,-10),(14,-10)],2)

def tower_office(kind,interior):
    if interior:
        if kind in ('b63','lotte'):return panorama(kind)
        room(20,16,5);group('OFFICE_LOBBY')
        for x in (-7,7):C('lobby-column',(x,3,2.5),.4,5,'silver',16)
        B('reception',(0,4,.6),(7,1.5,1.2),'stone',.1)
        for x in (-2,0,2):B('screen',(x,4,1.5),(.8,.12,.5),'screen')
        for x in (-5,5):
            for y in (-4,-1):table(x,y,2,.9,.5);chair(x-1.2,y);chair(x+1.2,y)
        sign('G VALLEY',0,7.8,3.7,9,'steel',.6);return
    slab(23,22);group('TOWER')
    if kind=='lotte':
        n=32;levels=16;verts=[]
        for j in range(levels+1):
            z=j*2.8;r=4.1*(1-.82*(j/levels)**1.15)
            verts.extend([(r*math.copysign(abs(math.cos(i*2*pi/n))**.55,math.cos(i*2*pi/n)),r*math.copysign(abs(math.sin(i*2*pi/n))**.55,math.sin(i*2*pi/n)),z) for i in range(n)])
        faces=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(levels) for i in range(n)]
        k.mesh('tapered-tower',verts,faces,'glass2')
        for i in range(n):
            for j in range(levels):beam('tower-rib',verts[j*n+i],verts[(j+1)*n+i],.035,'silver')
        for j in range(1,levels):
            for i in range(n):beam('floor-band',verts[j*n+i],verts[j*n+(i+1)%n],.025,'silver')
        for side in (-1,1):
            k.mesh('split-crown',[(side*.15,-.7,44.7),(side*.75,-.7,44.7),(side*.36,-.25,47.2),(side*.15,.7,44.7),(side*.75,.7,44.7),(side*.36,.25,47.2)],[(0,1,2),(3,5,4),(0,3,4,1),(0,2,5,3),(1,4,5,2)],'silver')
    elif kind=='b63':
        k.material('gold-glass',(.42,.28,.10),.22,.7)
        B('gold-tower',(0,1,15),(7,5.4,30),'gold-glass',.2)
        for z in range(1,30):B('gold-floor-line',(0,-1.75,z),(7,.07,.04),'silver')
        for x in (-3.3,-2.2,-1.1,0,1.1,2.2,3.3):B('gold-rib',(x,-1.78,15),(.06,.08,30),'silver')
        B('roof-mechanical',(0,1,30.6),(4.8,3.6,1.2),'silver')
    else:
        for x,y,h,w in [(-5,3,22,7),(5,0,16,6)]:
            B('office-tower',(x,y,h/2),(w,7,h),'glass',.1)
            for z in range(1,h):B('office-floor-band',(x,y-3.55,z),(w,.08,.055),'silver')
            for xx in range(-2,3):B('curtain-rib',(x+xx*1.2,y-3.56,h/2),(.045,.08,h),'silver')
            B('roof-cap',(x,y,h),(w+.3,7.3,.2),'silver')
    B('podium',(0,0,1.4),(16.4,12,2.8),'chalk',.06);facade(0,-6.07,1.4,14,2.4,8)
    sign({'gasan':'G VALLEY','b63':'63 SQUARE','lotte':'LOTTE WORLD TOWER'}[kind],0,-6.2,2.7,12,'steel',.45)
    for x in (-9,9):tree(x,-5,3)

def assembly(interior):
    if interior:
        room(24,22,6,'wood');group('CHAMBER')
        B('dais',(0,7,.5),(9,4,1),'wood',.05);B('speaker-rostrum',(0,6,1.2),(2,1,1.4),'oak',.04)
        for row in range(5):
            r=5+row*1.8
            for j in range(13):
                t=pi+pi*(j+.5)/13;x=r*math.cos(t);y=5+r*math.sin(t)
                table(x,y,1.25,.65);chair(x,y-.65,'blue')
        C('wall-emblem',(0,10.8,4.7),.65,.1,'yellow',32).rotation_euler.x=pi/2
        return
    slab(32,25,True);group('ASSEMBLY');B('building-core',(0,2,4.1),(23,13,8.2),'chalk')
    facade(0,-4.55,4.4,21,6.5,14)
    for x in range(-12,13,2):B('grand-column',(x,-5.3,4.5),(.65,.8,9),'pale')
    for x in (-12,12):
        for y in (-2,1,4,7):B('side-column',(x,y,4.5),(.65,.7,9),'pale')
    B('entablature',(0,1,9.2),(26,16,.65),'pale',.04)
    dome('green-dome',6,6,9.5,3.3,'glass2')
    for i in range(16):
        t=i*pi/8
        for j in range(10):
            u=j*pi/20;v=(j+1)*pi/20
            beam('dome-rib',(6*math.cos(u)*math.cos(t),6*math.cos(u)*math.sin(t),9.5+3.3*math.sin(u)),(6*math.cos(v)*math.cos(t),6*math.cos(v)*math.sin(t),9.5+3.3*math.sin(v)),.035,'silver')
    stairs(0,-9,15,7,.38,.14);path([(0,-12),(0,-9)],5)

def gangnam(interior):
    if interior:
        room(21,16,3.6);group('METRO')
        for x in (-7,0,7):B('platform-column',(x,3,1.8),(.65,.65,3.6),'chalk')
        for x in range(-8,9,2):
            B('screen-door',(x,7.7,1.4),(1.85,.12,2.8),'glass');B('screen-frame',(x-.9,7.6,1.4),(.07,.12,2.8),'silver')
        B('tactile-line',(0,6.2,.075),(20,.5,.06),'yellow')
        for x in (-5,-3,-1,1,3,5):B('ticket-gate',(x,-3,.6),(.55,1.9,1.2),'silver',.06)
        sign('2   GANGNAM   >',0,7.4,3.1,10,'grass',.55);return
    slab(17,15);group('METRO_ENTRY')
    B('stairs-void',(0,0,.04),(4.8,8,.08),'steel')
    # Entry volume is raised slightly for the miniature; steps remain visible.
    for i in range(12):B('entry-step',(0,-4+i*.48,.13+i*.11),(4.3,.5,.17),'concrete')
    for x in (-2.6,2.6):B('entry-wall',(x,0,1.1),(.35,9,2.2),'stone')
    for y in (-3,-1,1,3):
        for j in range(16):
            u=j*pi/16;v=(j+1)*pi/16
            beam('arch-frame',(2.8*math.cos(u),y,2.0+2.3*math.sin(u)),(2.8*math.cos(v),y,2.0+2.3*math.sin(v)),.07,'silver')
        for x in (-2.7,0,2.7):beam('canopy-rail',(x,-3,2 if x else 4.3),(x,3,2 if x else 4.3),.06,'steel')
    sign('2  GANGNAM',0,-3.2,3,5.6,'grass',.46)
    C('metro-sign-post',(5,-4,1.9),.10,3.8,'silver',12);sign('EXIT 10',5,-4,3.6,2.8,'grass',.35)

def sebitseom(interior):
    if interior:
        room(19,16,4.5);group('WATERFRONT_CAFE');facade(0,7.8,2.2,18,4,12)
        for x in (-6,0,6):
            for y in (-3,2):table(x,y,2.2,1.1);chair(x-.7,y-.9);chair(x+.7,y-.9)
        B('service-counter',(-6,5,.6),(5,1.1,1.2),'wood');sign('SOME SEVIT',0,7.6,3.8,9,'steel',.5);return
    slab(33,22);group('WATER');B('river',(0,0,.025),(32.8,21.8,.08),'water')
    for x,y,rx,ry,h in [(-7,2,7,6,5),(8,3,5.5,4.8,4),(5,-6,3,2.5,2.4)]:
        group('ISLAND');o=C('island-deck',(x,y,.25),1,.45,'pale',64);o.scale=(rx+1,ry+1,1)
        o=C('elliptic-pavilion',(x,y,h/2+.5),1,h,'glass',64);o.scale=(rx,ry,1)
        for i in range(48):
            t=i*pi/24;beam('curved-rib',(x+rx*math.cos(t),y+ry*math.sin(t),.5),(x+rx*math.cos(t+.13),y+ry*math.sin(t+.13),h+.5),.055,'silver')
        o=dome('pavilion-roof',rx,ry,h+.5,.8,'silver');o.location=(x,y,0)
    group('BRIDGES');path([(-3,2),(4,3)],2,'pale',.32);path([(8,0),(5,-6)],1.8,'pale',.32);path([(-7,-4),(-7,-11)],2.5,'pale',.32)

def market(interior):
    if interior:
        room(19,23,4,'cream');group('STALLS')
        for side in (-1,1):
            for y in (-7,-2,3,8):
                x=side*6;B('market-counter',(x,y,.55),(4.5,3.6,1.1),'wood',.03)
                for xx in (-1.3,0,1.3):
                    for yy in (-1,.5):
                        B('produce-crate',(x+xx,y+yy,1.2),(1.1,1.1,.3),'oak')
                        for j in range(4):sphere('produce',(x+xx+rand.uniform(-.3,.3),y+yy+rand.uniform(-.3,.3),1.5),(.16,.16,.18),rand.choice(['yellow','cream','red']),1)
                sign('HERBS  /  GRAIN',x,y+1.7,2.5,4.5,'grass',.28)
        sign('GYEONGDONG MARKET',0,11.3,3.3,14,'red',.55);return
    slab(28,23);group('MARKET')
    for side in (-1,1):
        for y in (-6,0,6):
            x=side*8;B('market-building',(x,y,3),(9,5.6,6),'brick',.04)
            facade(x,y-2.9,1.6,7,2.7,4);B('market-awning',(x,y-3.3,3),(8,1.2,.18),'red')
            sign('HERBS & GRAIN',x,y-3,3.7,8,'cream',.38)
    group('ARCADE');B('entry-lintel',(0,-8.8,4),(9,1,.9),'cream');sign('GYEONGDONG MARKET',0,-9.4,4,8,'red',.42)
    for x in (-4,4):B('entry-pier',(x,-8.8,2),(.55,.8,4),'cream')
    path([(0,-11),(0,11)],6)

def street_shop(kind,interior):
    label={'itaewon':'WORLD STREET PUB','karaoke':'COIN MUSIC','clawshop':'PLUSH ARCADE','furniture':'AEKI HOME'}[kind]
    color={'itaewon':'wood','karaoke':'blue','clawshop':'rose','furniture':'cream'}[kind]
    if interior:
        room(17,16,3.8,'brick' if kind=='itaewon' else 'chalk');group('SHOP_CONTENTS')
        if kind=='itaewon':
            B('bar',(0,5,.65),(12,1.4,1.3),'wood');B('bar-top',(0,5,1.35),(12.2,1.6,.12),'oak')
            for x in range(-5,6):C('bar-stool',(x,3.8,.8),.28,.12,'steel',12);C('stool-leg',(x,3.8,.4),.06,.8,'silver',8)
            for x in (-5,1,5):table(x,-3,2,.9);chair(x-.6,-4);chair(x+.6,-4)
            for x in range(-5,6,2):C('bottle',(x,6,1.6),.09,.45,'grass',10)
        elif kind=='karaoke':
            for x in (-5,5):
                for y in (-4,3):
                    B('booth-divider',(x,y+2,1.5),(5,.15,3),'wood')
                    B('booth-sofa',(x,y+1,.45),(4,1,.8),'red',.12)
                    B('booth-back',(x,y+1.4,1),(4,.18,1),'red',.09)
                    B('karaoke-screen',(x,y-1.4,1.5),(2,.18,1.2),'screen',.04)
                    table(x,y,1.5,.8,.6)
                    beam('microphone',(x,y-.2,.75),(x+.2,y-.2,.8),.045,'steel')
                    B('LED',(x,y+1.9,2.7),(4.5,.08,.07),'light')
        elif kind=='clawshop':
            for x in (-6,6):
                for y in (-5,-1,3):
                    B('claw-machine',(x,y,1.35),(2.3,2.8,2.7),'white',.05)
                    B('front-glass',(x,y-1.45,1.7),(1.95,.08,1.7),'glass2')
                    B('control-panel',(x,y-1.65,.75),(2.1,.4,.22),'rose')
                    for dx in (-.75,.75):B('LED-upright',(x+dx,y-1.51,1.7),(.07,.05,1.7),'light')
                    for j in range(3):
                        xx=x+(j-1)*.55;sphere('plush',(xx,y-1.54,1.3),(.22,.12,.24),'pink',1)
                        for dx in (-.12,.12):sphere('plush-ear',(xx+dx,y-1.55,1.55),(.09,.08,.11),'pink',1)
        else:
            for x,y in [(-5,-3),(3,3)]:
                B('sofa',(x,y,.45),(4.4,1.3,.8),'cream',.15);B('sofa-back',(x,y+.5,1),(4.4,.25,1),'cream',.1);table(x,y-2,2.4,1.1,.55)
            table(4,-4,3.2,1.5)
            for x in (3,5):chair(x,-5.1);chair(x,-2.9)
            for z in (.5,1.2,1.9,2.6):B('display-shelf',(-5,5,z),(5,1,.1),'wood')
        sign(label,0,7.8,3.15,12,color,.55);return
    slab(22,18);group('SHOP_BUILDING');h=7 if kind not in ('clawshop',) else 4.5
    B('shop-shell',(0,1,h/2),(17,11,h),'brick' if kind=='itaewon' else 'chalk',.06)
    facade(0,-4.6,1.7,15,3,7)
    if h>5:facade(0,-4.6,5.5,15,2,7)
    B('shop-canopy',(0,-5,3.4),(17.3,1.8,.2),color,.04);sign(label,0,-5.1,3.9,14,color,.7)
    if kind=='itaewon':
        for x in (-6,0,6):table(x,-7,2,.9);chair(x-.6,-8);chair(x+.6,-8)
        for x in range(-8,9,2):sphere('festoon',(x,-6.5,5),(.10,.1,.12),'light',1)
        beam('festoon-wire',(-8,-6.5,5),(8,-6.5,5),.015,'steel')
    else:
        for x in (-8.5,8.5):B('entry-light',(x,-4.8,2),(.12,.12,3.7),'light')

def changpowon(interior=False):
    slab(28,24,True);group('WETLAND');k.rounded('wetland-pond',0,0,17,14,6,.02,.06,'water')
    path([(-14,-8),(-6,-8),(1,-2),(8,-2),(8,10)],2,'wood',.25)
    for x,y in [(-7,3),(-4,5),(3,5),(6,3),(-4,-1)]:
        for j in range(10):
            xx=x+rand.uniform(-1,1);yy=y+rand.uniform(-1,1);beam('iris-stem',(xx,yy,.1),(xx,yy,.8),.02,'leaf')
            sphere('iris-flower',(xx,yy,.85),(.13,.13,.12),'blue',1)
    for x,y in [(-11,5),(11,6),(-10,-4),(11,-8)]:tree(x,y,3.7)
    for x in (-8,8):bench(x,-9)
    sign('SEOUL IRIS GARDEN',0,-11,1.1,7,'wood',.4)

def hwarangdae(interior):
    if interior:
        room(7,21,3.1,'cream');group('RAILCAR_INTERIOR')
        for x in (-2.7,2.7):
            B('longitudinal-seat',(x,1,.6),(1.1,16,.5),'red',.1)
            B('seat-back',(x+(.4 if x>0 else -.4),1,1.1),(.16,16,.9),'red',.08)
            for y in range(-7,10,3):beam('grabpole',(x*.7,y,0),(x*.7,y,2.8),.035,'silver')
        for y in range(-7,10,3):B('window-opening',(-3.4,y,2),(.08,2.4,1.2),'glass2')
        for x in (-1.4,1.4):beam('overhead-rail',(x,-9,2.7),(x,9,2.7),.035,'silver')
        sign('HWARANGDAE',0,10.3,2.2,5,'grass',.45);return
    slab(34,19,True);group('RAIL_TRACK')
    for y in (-2,3):
        for x in range(-16,17):B('sleeper',(x,y,.1),(.25,2.2,.16),'wood')
        for dy in (-.7,.7):B('rail',(0,y+dy,.23),(33,.08,.12),'steel')
    group('TRAIN');B('railcar-body',(0,-2,1.8),(14,2.6,2.5),'cream',.16)
    B('railcar-stripe',(0,-3.34,1.35),(13.5,.05,.35),'red')
    for x in range(-5,6,2):window(x,-3.36,2.3,1.35,1.1)
    for x in (-4,4):
        for y in (-3,-1):
            o=C('train-wheel',(x,y,.5),.42,.2,'steel',16);o.rotation_euler.x=pi/2
    group('STATION');B('station-house',(-10,6,1.6),(9,4,3.2),'pale');roof_gable(-10,6,10,5,3.2,1.3,'red')
    facade(-10,3.9,1.5,7,2.4,4)
    sign('HWARANGDAE',-10,3.8,3,7,'wood',.4)
    for x in (8,13):tree(x,6,4)

def seokchon(interior=False):
    slab(32,24,True);group('LAKE');o=C('lake',(0,0,.05),1,.10,'water',64);o.scale=(12,8,1)
    ellipse_ring('lakeside-path',14,10,.91,.04,.08,'brick2')
    for i in range(18):
        t=i*pi/9;x=14.6*math.cos(t);y=10.8*math.sin(t);tree(x,y,3)
        if i%3==0:sphere('cherry-blossom',(x,y,3),(.9,.85,.7),'pink',1)
    group('TERRACES')
    for j in range(4):B('waterside-step',(0,-10.5+j*.5,.15+j*.12),(10-j,.5,.25),'stone')
    for x in (-6,6):bench(x,-9)

def amsa(interior):
    if interior:
        slab(14,14);group('PITHOUSE')
        C('earth-floor',(0,0,.02),6,.10,'soil',32)
        for i in range(18):
            t=i*pi/9;beam('timber-frame',(5.5*math.cos(t),5.5*math.sin(t),.05),(.3*math.cos(t),.3*math.sin(t),4.2),.09,'wood')
        for i in range(10):
            t=i*pi/5;sphere('hearth-stone',(1.15*math.cos(t),1.15*math.sin(t),.18),(.3,.25,.2),'stone',1)
        for x,y in [(-3,2),(3,2),(-3,-2)]:C('pottery',(x,y,.4),.4,.8,'brick',20,.28)
        B('sleeping-mat',(3,-1,.1),(2.8,2,.10),'cream');return
    slab(27,22,True)
    for x,y,r,h in [(-6,2,4.3,5),(5,4,4,4.7),(3,-5,3.5,4)]:
        group('PITHOUSES');C('thatch-roof',(x,y,h/2),r,h,'cream',32,.15)
        for i in range(32):
            t=i*pi/16;beam('thatch-rib',(x+r*math.cos(t),y+r*math.sin(t),.1),(x+.17*math.cos(t),y+.17*math.sin(t),h),.025,'wood')
        B('entry-dark',(x,y-r+.15,.95),(1.4,.2,1.9),'steel')
        for dx in (-.8,.8):beam('entry-post',(x+dx,y-r,0),(x+dx,y-r,2),.09,'wood')
        B('entry-lintel',(x,y-r,2),(1.9,.3,.2),'wood')
    path([(-13,-9),(-6,-9),(-6,-3),(0,-1),(7,-1)],2)
    sign('AMSA PREHISTORIC SITE',-4,-10,1.2,8,'wood',.4)

def nodeul(interior):
    if interior:
        room(22,22,6,'steel');group('LIVE_HOUSE')
        B('stage',(0,7,.6),(16,6,1.2),'steel');B('LED-wall',(0,10,3.4),(13,.2,4),'screen')
        for x in (-9,9):B('speaker-stack',(x,7,2.1),(1.3,1.3,4.2),'steel',.07)
        for y in range(-7,4,2):
            for x in [-8,-6,-4,-2,2,4,6,8]:chair(x,y,'steel')
        for y in (-6,0,6):beam('lighting-truss',(-10,y,5.5),(10,y,5.5),.09,'silver')
        sign('NODEUL LIVE',0,9.8,3.4,10,'blue',.8);return
    slab(32,18,True);group('CAMPUS')
    for x,y,w,d,h in [(-9,2,10,9,4),(7,2,13,9,6),(-2,-4,7,4,2.8)]:
        B('culture-volume',(x,y,h/2),(w,d,h),'chalk',.04)
        facade(x,y-d/2-.06,1.6,w-1,2.9,5)
        for xx in range(int(-w/2)+1,int(w/2)):B('vertical-cladding',(x+xx,y-d/2-.12,h/2),(.04,.05,h),'silver')
    B('lawn-deck',(0,0,.05),(5,14,.10),'grass');path([(-15,-7),(15,-7)],3)
    stairs(-9,-7,7,6,.25,.15);sign('NODEUL LIVE HOUSE',7,-2.7,4.3,11,'steel',.5)

def license(interior):
    if interior:
        room(21,16,3.6);group('SERVICE_HALL')
        for x in range(-8,9,3):
            B('service-counter',(x,5,.55),(2.5,1.1,1.1),'chalk');B('monitor',(x,5,1.5),(.7,.12,.5),'screen')
            sign(str((x+8)//3+1),x,5,2.8,1,'blue',.4)
        for x in (-6,-2,2,6):
            for y in (-5,-2,1):chair(x,y,'blue')
        sign('DRIVER LICENSE CENTER',0,7.8,3,16,'blue',.6);return
    slab(34,27,True);group('DRIVING_COURSE')
    k.rounded('test-track',0,-2,29,17,3,.03,.1,'asphalt')
    k.rounded('track-island',0,-2,22,10,2,.145,.04,'grass')
    for x in (-6,6):B('cross-road',(x,-2,.18),(3,16,.05),'asphalt')
    for y in (-8,4):
        for x in range(-12,13,3):B('lane-marking',(x,y,.19),(1.5,.07,.015),'yellow')
    for x in (-9,0,9):
        for y in (-9.3,5.3):C('traffic-cone',(x,y,.38),.16,.6,'red',12,.04)
    group('ADMIN');B('admin-building',(0,10,2),(27,5,4),'chalk')
    facade(0,7.4,2.2,24,2.8,12);sign('DOBONG DRIVER LICENSE',0,7.2,3.8,17,'blue',.55)

EXTRA={'namsan':namsan,'museum':museum,'worldcup':lambda i:stadium('worldcup',i),'mokdong':apartments,'gocheok':lambda i:stadium('gocheok',i),'gasan':lambda i:tower_office('gasan',i),'assembly':assembly,'b63':lambda i:tower_office('b63',i),'gangnamstn':gangnam,'ballpark':lambda i:stadium('ballpark',i),'lotte':lambda i:tower_office('lotte',i),'sebitseom':sebitseom,'gyeongdong':market,'itaewon':lambda i:street_shop('itaewon',i),'karaoke':lambda i:street_shop('karaoke',i),'clawshop':lambda i:street_shop('clawshop',i),'furniture':lambda i:street_shop('furniture',i),'changpowon':changpowon,'hwarangdae':hwarangdae,'seokchon':seokchon,'amsa':amsa,'nodeul':nodeul,'license':license}
NO_INSIDE={'changpowon','seokchon'}
a.BUILDERS.update(EXTRA)
ALL=[x+s for x in EXTRA for s in (['_exterior'] if x in NO_INSIDE else ['_exterior','_interior'])]
if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['all']
    for asset in (ALL if args[0]=='all' else [args[0]]):a.run(asset,'--render-only' in args)
