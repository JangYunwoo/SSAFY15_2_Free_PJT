"""Reference-inspired Noryangjin market, authored geometry in metres."""
import bpy, math, sys, importlib.util
from pathlib import Path
from mathutils import Vector

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent if HERE.name=='scripts' else HERE
spec=importlib.util.spec_from_file_location('kit',HERE/'build_assets.py')
k=importlib.util.module_from_spec(spec); spec.loader.exec_module(k)
k.ROOT=ROOT; k.OUT=ROOT/'exports'; k.RENDERS=ROOT/'renders'
k.ASSET='noryangjin_fish_market'
box,mesh,beam=k.box,k.mesh,k.beam
FONT=None

def label(name,body,loc,size,mat='market-blue'):
    o=k.text(name,body,loc,size,mat)
    if any(ord(c)>127 for c in body): o.data.font=FONT
    o.data.extrude=.018
    return o

def smooth_polygon(points,steps=6):
    result=[]
    for i,p1 in enumerate(points):
        p0,p2,p3=points[i-1],points[(i+1)%len(points)],points[(i+2)%len(points)]
        for j in range(steps):
            t=j/steps
            result.append(tuple(.5*((2*p1[a])+(-p0[a]+p2[a])*t+(2*p0[a]-5*p1[a]+4*p2[a]-p3[a])*t*t+(-p0[a]+3*p1[a]-3*p2[a]+p3[a])*t*t*t) for a in range(2)))
    return result

# Counter-clockwise front silhouette. Long roof, low saddle, raised right wing.
OUTLINE=smooth_polygon([(-23,7),(-24,9),(-26,15),(-25.7,17),(-24,17.6),
    (-17,17.6),(1,17.6),(7,17.5),(8.7,16.8),(11.1,12.6),(12.8,10.6),
    (16.5,10.7),(18.2,12),(20.1,16),(23.5,16),(24.7,15.3),
    (24.2,12),(23.5,8),(22.5,7.3),(8,6.7),(-14,6.7),(-21,6.7)],4)

def inset(poly,width):
    # Polygon orientation-independent inward offset, capped at acute corners.
    area=sum(poly[i][0]*poly[(i+1)%len(poly)][1]-poly[(i+1)%len(poly)][0]*poly[i][1] for i in range(len(poly)))
    sign=1 if area>0 else -1
    out=[]
    for i,p in enumerate(poly):
        a=(Vector(p)-Vector(poly[i-1])).normalized()
        b=(Vector(poly[(i+1)%len(poly)])-Vector(p)).normalized()
        na=Vector((-a.y,a.x))*sign; nb=Vector((-b.y,b.x))*sign
        n=(na+nb).normalized(); d=width/max(.4,n.dot(na))
        out.append(tuple(Vector(p)+n*d))
    return out

INNER=inset(OUTLINE,.48)

def extrude_profile(name,poly,y1,y2,mat):
    n=len(poly)
    verts=[(x,y,z) for y in (y1,y2) for x,z in poly]
    return mesh(name,verts,[tuple(range(n-1,-1,-1)),tuple(range(n,n*2))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],mat)

def rim(y):
    n=len(OUTLINE)
    verts=[(x,y,z) for poly in (OUTLINE,INNER) for x,z in poly]
    mesh('continuous-silver-ribbon',verts,[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],'silver')
    for i in range(n):
        j=(i+1)%n
        mesh('ribbon-return',[(OUTLINE[i][0],y,OUTLINE[i][1]),(OUTLINE[j][0],y,OUTLINE[j][1]),(OUTLINE[j][0],y+.32,OUTLINE[j][1]),(OUTLINE[i][0],y+.32,OUTLINE[i][1])],[(0,1,2,3)],'silver-dark')

def clip(poly,axis,value,greater):
    out=[]
    for a,b in zip(poly,poly[1:]+poly[:1]):
        ina=(a[axis]>=value) if greater else (a[axis]<=value)
        inb=(b[axis]>=value) if greater else (b[axis]<=value)
        if ina: out.append(a)
        if ina!=inb:
            t=(value-a[axis])/(b[axis]-a[axis])
            out.append(tuple(a[d]+t*(b[d]-a[d]) for d in range(2)))
    return out

def facade(y,back=False):
    for i in range(43):
        for j in range(8):
            x,z=-26+i*1.2,6.5+j*1.45
            poly=INNER[:]
            for axis,v,g in [(0,x+.025,True),(0,x+1.175,False),(1,z+.025,True),(1,z+1.425,False)]:
                poly=clip(poly,axis,v,g)
                if len(poly)<3: break
            if len(poly)<3: continue
            area=abs(sum(poly[t][0]*poly[(t+1)%len(poly)][1]-poly[(t+1)%len(poly)][0]*poly[t][1] for t in range(len(poly))))
            if area<.001: continue
            mat='pane-'+str((i*7+j*3+(i*j)%5)%5)
            mesh('reflective-curtain-panel',[(a,y,b) for a,b in poly],[tuple(range(len(poly)))],mat)
    rim(y-.04 if not back else y+.04)

def fish(x,y,z,scale=.5):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1,location=(x,y,z))
    o=k.link(bpy.context.object,'display-fish','fish-silver'); o.scale=(scale,scale*.24,scale*.19)
    mesh('fish-tail',[(x+scale*.7,y,z),(x+scale*1.3,y-.2*scale,z),(x+scale*1.3,y+.2*scale,z)],[(0,1,2)],'fish-silver')

def build(detail=True):
    k.collection('SITE')
    k.rounded('site-plinth',0,0,60,29,.6,-.42,.42,'paving')
    box('pedestrian-plaza',(0,-11.8,.08),(57,5.5,.16),'paving-light')
    box('rear-loading-lane',(0,11,.015),(56,5.8,.03),'asphalt')
    k.collection('BUILDING')
    box('lower-market-hall',(0,0,2.2),(49,17,4.4),'market-white',.06)
    box('parking-core',(0,2,5.4),(47,11,2.2),'market-shadow')
    for z in (3.8,6.5):
        box('long-horizontal-deck',(0,-.4,z),(51,18.5,.42),'market-white',.055)
    # Full depth metal shell follows the flowing facade silhouette.
    shell=extrude_profile('sculpted-upper-volume',OUTLINE,-7.7,7.5,'silver')
    for p in shell.data.polygons[2:]: p.use_smooth=True
    # Front opaque glass is a lightweight reflective stylization, not a photo map.
    k.collection('FACADE')
    facade(-7.78)
    if detail: facade(7.58,True)
    for x in range(-23,24,3):
        for z in (2,5.15):
            box('open-arcade-column',(x,-8.3,z),(.38,.65,2.5),'market-white',.025)
    for z in (1.9,4.9):
        for x in range(-22,24,3):
            box('lower-ribbon-window',(x,-8.54,z),(2.75,.065,1.35),'pane-1')
    for x in (-15,-2,11):
        box('blue-zone-marker',(x,-8.62,5.1),(4.4,.08,2.25),'market-blue')
    k.collection('BRANDING')
    label('market-korean-sign','노량진수산물도매시장',(-5.8,-7.94,15.25),1.2)
    label('market-english-sign','NORYANGJIN FISHERIES WHOLESALE MARKET',(-5.8,-7.95,14.15),.28)
    # Authored blue/green fish wave icon rather than a source-photo logo decal.
    for z,mat in [(15.6,'market-blue'),(15.15,'market-green')]:
        pts=[(-20,-8,z),(-19,-8,z+.35),(-17.8,-8,z+.2),(-16.5,-8,z-.1),(-15.4,-8,z+.4)]
        for a,b in zip(pts,pts[1:]): beam('fish-wave-mark',a,b,.11,mat)
    for x,letter in [(-15,'D'),(-2,'C'),(11,'B')]:
        label('parking-zone',letter+'  |  P',(x,-8.74,5.05),1.15,'white')
    for x in (-17,0,17):
        box('entry-header',(x,-8.8,3),(6,.22,.6),'market-blue')
        label('entry-sign','수산시장  '+str(1+int((x+17)/17))+'문',(x,-8.94,3),.38,'white')
    if not detail: return
    k.collection('MARKET_DETAILS')
    for x in (-17,0,17):
        box('entry-recess',(x,-8.6,1.45),(5.5,.12,2.6),'market-shadow')
        for dx in (-1.8,0,1.8):
            box('entry-glass',(x+dx,-8.75,1.5),(1.7,.07,2.4),'pane-0')
            box('door-frame',(x+dx-.85,-8.84,1.5),(.055,.08,2.5),'silver-dark')
        box('entry-canopy',(x,-9.7,3.35),(6.6,2.5,.17),'silver',.045)
    for x in (-10,-6,6,10):
        box('stall-body',(x,-9.3,.65),(2.6,1.25,1.1),'market-blue',.06)
        box('steel-counter',(x,-9.3,1.24),(2.75,1.4,.09),'silver',.03)
        for dx in (-.8,0,.8):
            box('seafood-tray',(x+dx,-9.3,1.31),(.68,1.05,.08),'ice',.03)
            fish(x+dx,-9.45,1.4,.24); fish(x+dx,-9.05,1.4,.22)
        for dx in (-1.15,1.15):
            beam('stall-awning-post',(x+dx,-9.2,1.2),(x+dx,-9.2,2.5),.035,'silver-dark')
        box('stall-awning',(x,-9.2,2.55),(2.9,1.6,.1),'market-blue',.05)
    k.collection('BUILDING_DETAILS')
    # Horizontal slit windows on both broad end walls.
    for side in (-1,1):
        for z in (10.5,12):
            pts=[]
            for zz in (z-.17,z+.17):
                hits=[]
                for a,b in zip(OUTLINE,OUTLINE[1:]+OUTLINE[:1]):
                    if min(a[1],b[1])<=zz<max(a[1],b[1]):
                        hits.append(a[0]+(b[0]-a[0])*(zz-a[1])/(b[1]-a[1]))
                xx=(min(hits) if side<0 else max(hits))+side*.018
                pts.extend([(xx,-3.5,zz),(xx,5.5,zz)])
            mesh('end-slit-window',pts,[(0,1,3,2)],'pane-0')
    for x in range(-22,24,4):
        box('rear-loading-door',(x,8.62,1.6),(2.8,.13,2.8),'silver-dark')
        for z in (.6,1,1.4,1.8,2.2,2.6):
            box('loading-shutter-rib',(x,8.71,z),(2.65,.035,.035),'silver')
        box('rear-bumper',(x,9.15,.35),(3.1,.3,.25),'frame')
    for x in (-14,-8,-2,4):
        box('roof-equipment',(x,2,18.1),(2.9,3,1),'silver-dark',.04)
        for j in range(5):
            box('equipment-louver',(x-1.1+j*.55,.46,18.1),(.25,.045,.65),'frame')
    # Fine roof joints emphasize the continuous sheet-metal surface.
    for i in range(0,len(OUTLINE),3):
        x,z=OUTLINE[i]
        if z>16.8: beam('roof-seam',(x,-7.3,z+.025),(x,7.3,z+.025),.014,'silver-dark')
    k.collection('SITE_DETAILS')
    for x in range(-25,26,5):
        k.bollard(x,-11.1)
    for x in (-26,26):
        k.planter(x,-10.7,2.2,1.4)
        k.tree(x,-10.7,.9)
    for x in range(-24,25,3):
        box('plaza-joint',(x,-12.8,.17),(.018,2.4,.01),'stone-shadow')
    for x in (-22,-12,12,22):
        box('loading-bay-marking',(x,11.8,.045),(3.7,.07,.012),'yellow')

oldframe=k.frame_camera
def frame(back=False):
    oldframe(back)
    scene=bpy.context.scene; cam=scene.camera
    target=Vector((0,0,8))
    direction=Vector((-.65,-1.5,.6) if not back else (.8,1.5,.9)).normalized()
    cam.location=target+direction*85
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update()
    inv=cam.matrix_world.inverted()
    pts=[inv@(o.matrix_world@Vector(c)) for o in scene.objects if o.type=='MESH' and o.users_collection[0].name!='STUDIO' for c in o.bound_box]
    xs,ys=[p.x for p in pts],[p.y for p in pts]
    aspect=scene.render.resolution_x/scene.render.resolution_y
    cam.data.ortho_scale=max(max(xs)-min(xs),(max(ys)-min(ys))*aspect)*1.13
    cam.location+=cam.matrix_world.to_quaternion()@Vector(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,0))
k.frame_camera=frame

def main():
    global FONT
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k.palette()
    if 'logo' in k.M: bpy.data.materials.remove(k.M.pop('logo'))
    for image in list(bpy.data.images):
        if image.users==0: bpy.data.images.remove(image)
    FONT=bpy.data.fonts.load('C:/Windows/Fonts/malgunbd.ttf')
    for name,c,rough,metal in [('silver',(.66,.69,.69),.37,.45),('silver-dark',(.28,.34,.36),.4,.5),('market-white',(.79,.8,.76),.65,.15),('market-shadow',(.07,.13,.15),.75,0),('market-blue',(.008,.24,.54),.4,.2),('market-green',(.04,.52,.24),.45,.1),('fish-silver',(.52,.67,.7),.28,.6),('ice',(.66,.85,.88),.35,.05),('studio',(.28,.36,.35),.9,0)]:
        k.material(name,c,rough,metal)
    for i,c in enumerate([(.13,.26,.3),(.25,.39,.41),(.4,.49,.47),(.5,.53,.46),(.31,.43,.46)]):
        k.material('pane-'+str(i),c,.23,.65)
    draft='--draft' in sys.argv; block='--blockout' in sys.argv
    build(not block)
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type=='FONT': o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH')
    k.setup_stage()
    bpy.context.scene.render.resolution_x=1600
    bpy.context.scene.render.resolution_y=1000
    k.render(k.ASSET+('_blockout' if block else '_draft' if draft else '_hero'),draft=draft or block)
    if not draft and not block:
        k.export_asset()
        k.render(k.ASSET+'_rear',back=True,draft=True)

if __name__=='__main__': main()
