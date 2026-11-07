import bpy, math, os, json, struct, argparse, sys
from mathutils import Vector, Euler
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene; scene.render.fps=60; scene.frame_start=0; scene.frame_end=108

def p(v): return (v[0],-v[2],v[1])
def mat(name,color,metal=0,rough=.48):
 m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
 bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); bs.inputs['Base Color'].default_value=(*color,1); bs.inputs['Metallic'].default_value=metal; bs.inputs['Roughness'].default_value=rough
 return m
sage=mat('Sage enamel',(.29,.39,.29),.35); dark=mat('Graphite steel',(.055,.068,.065),.7,.32); wood=mat('Warm walnut',(.35,.16,.075),.05); cream=mat('Cream cloth',(.76,.70,.57)); skin=mat('Peach glove',(.81,.51,.37)); red=mat('Front bead',(.85,.12,.065)); silver=mat('Pale markings',(.76,.78,.65),.2)
def empty(name,parent=None,loc=(0,0,0)):
 o=bpy.data.objects.new(name,None); bpy.context.collection.objects.link(o); o.parent=parent; o.location=p(loc); return o
def box(name,loc,dims,material,parent,bevel=.008):
 bpy.ops.mesh.primitive_cube_add(size=1,location=p(loc)); o=bpy.context.object; o.name=name; o.dimensions=tuple(abs(v) for v in p(dims)); bpy.context.view_layer.update(); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.parent=parent; o.data.materials.append(material)
 if bevel:
  mod=o.modifiers.new('Soft machined edges','BEVEL'); mod.width=bevel; mod.segments=2; o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 return o
def cyl(name,loc,radius,depth,material,parent,axis='z',verts=12):
 bpy.ops.mesh.primitive_cylinder_add(vertices=verts,radius=radius,depth=depth,location=p(loc)); o=bpy.context.object; o.name=name; o.parent=parent; o.data.materials.append(material)
 # Blender cylinder z -> glTF z uses Blender y; glTF x stays x.
 if axis=='z': o.rotation_euler[0]=math.pi/2
 elif axis=='x': o.rotation_euler[1]=math.pi/2
 return o

def tube(name,loc,outer,inner,depth,material,parent):
 verts=[]; faces=[]; count=20
 for z in [-depth/2,depth/2]:
  for radius in [outer,inner]:
   for i in range(count):
    angle=i*math.tau/count; verts.append(p((loc[0]+math.cos(angle)*radius,loc[1]+math.sin(angle)*radius,loc[2]+z)))
 for i in range(count):
  j=(i+1)%count
  faces.extend([(i,j,2*count+j,2*count+i),(count+j,count+i,3*count+i,3*count+j),(i,count+i,count+j,j),(2*count+j,3*count+j,3*count+i,2*count+i)])
 mesh=bpy.data.meshes.new(name); mesh.from_pydata(verts,[],faces); mesh.update()
 obj=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(obj); obj.parent=parent; obj.data.materials.append(material)
 return obj
def build_rifle():
 root=empty('viewmodel'); equip=empty('equip_pivot',root); pivot=empty('reload_pivot',equip); weapon=empty('weapon',pivot)
 box('receiver',(0,0,-.05),(.105,.115,.30),sage,weapon)
 box('lower receiver',(0,-.055,-.035),(.085,.055,.22),dark,weapon)
 box('handguard',(0,-.005,-.38),(.115,.10,.32),sage,weapon)
 for x in [-.059,.059]:
  box('walnut foregrip',(x,-.005,-.39),(.009,.058,.22),wood,weapon,.003)
  for z in [-.46,-.40,-.34]: box('vent',(x*1.07,.025,z),(.004,.008,.035),dark,weapon,.001)
 box('stock neck',(0,-.005,.145),(.075,.073,.14),dark,weapon)
 box('stock',(0,-.015,.22),(.085,.105,.15),sage,weapon)
 box('stock pad',(0,-.015,.299),(.09,.115,.025),dark,weapon)
 box('stock wood inset',(.045,-.01,.22),(.006,.05,.09),wood,weapon,.002)
 cyl('barrel',(0,.012,-.67),.022,.34,dark,weapon)
 cyl('barrel collar',(0,.012,-.56),.034,.048,sage,weapon)
 for z in [-.565,-.55]: cyl('collar groove',(0,.012,z),.035,.004,dark,weapon)
 cyl('muzzle brake',(0,.015,-.855),.032,.09,dark,weapon)
 for z in [-.875,-.85,-.825]: cyl('muzzle ring',(0,.015,z),.033,.003,silver,weapon)
 empty('muzzle',weapon,(0,.015,-.9))
 box('top rail',(0,.075,-.20),(.045,.018,.49),dark,weapon,.003)
 box('rail bedding',(0,.061,-.20),(.043,.022,.39),dark,weapon,.002)
 box('rear sight riser',(0,.094,.07),(.035,.022,.034),dark,weapon,.002)
 box('front sight tower',(0,.065,-.58),(.018,.065,.025),dark,weapon,.003)
 for i in range(13): box('rail tooth', (0,.086,.025-i*.035),(.052,.008,.015),dark,weapon,.002)
 for x in [-.021,.021]: box('rear sight upright',(x,.119,.07),(.007,.05,.012),dark,weapon,.002)
 box('rear sight bridge',(0,.145,.07),(.049,.006,.012),dark,weapon,.002)
 box('rear sight foot',(0,.099,.07),(.052,.008,.025),dark,weapon,.002)
 box('front sight post',(0,.105,-.58),(.008,.024,.014),dark,weapon,.002)
 cyl('front sight bead',(0,.12,-.58),.003,.008,red,weapon,'z')
 empty('sight_rear',weapon,(0,.12,.07)); empty('sight_front',weapon,(0,.12,-.58))
 box('ejection port',(.055,.022,-.025),(.004,.033,.085),dark,weapon,.003)
 bolt=empty('bolt',weapon); box('bolt plate',(.058,.022,-.025),(.006,.022,.06),silver,bolt,.002); cyl('bolt handle',(.075,.012,.005),.009,.036,dark,bolt,'x')
 box('grip',(0,-.135,.065),(.065,.16,.065),dark,weapon)
 box('grip wood',(0.034,-.14,.065),(.006,.11,.048),wood,weapon,.002)
 for x in [-.032,.032]: box('trigger guard side',(x,-.115,-.045),(.006,.009,.09),dark,weapon,.002)
 box('trigger guard front',(0,-.115,-.09),(.07,.009,.006),dark,weapon,.002)
 box('trigger',(0,-.098,-.025),(.006,.04,.008),silver,weapon,.002)
 mag=empty('magazine',weapon); box('magazine body',(0,-.15,-.16),(.073,.18,.105),dark,mag)
 box('magazine base',(0,-.245,-.16),(.081,.018,.115),sage,mag,.003)
 for z in [-.195,-.17,-.145,-.12]: box('magazine rib',(.038,-.15,z),(.004,.13,.006),silver,mag,.001)
 box('maker plate',(.054,.033,-.11),(.003,.024,.065),dark,weapon,.001)
 for i,h in enumerate([.012,.018,.014,.02]): box('DS01 mark',(.057,.032,-.13+i*.012),(.002,h,.004),silver,weapon,.0005)
 return root,pivot,weapon,mag,bolt

def build_compact(kind):
 root=empty('viewmodel'); equip=empty('equip_pivot',root); pivot=empty('reload_pivot',equip); weapon=empty('weapon',pivot)
 pistol=kind=='pistol'
 primary=cream if pistol else sage
 receiver_length=.25 if pistol else .32
 box('receiver',(0,.005,-.12),(.10,.10,receiver_length),primary,weapon)
 box('lower frame',(0,-.055,-.10),(.082,.055,.23),dark,weapon)
 if pistol:
  bolt=empty('bolt',weapon)
  box('slide',(0,.065,-.12),(.10,.07,.29),dark,bolt)
  for z in [.0,-.018,-.036]: box('slide serration',(.052,.065,z),(.003,.04,.005),silver,bolt,.001)
  box('barrel opening',(0,.063,-.271),(.038,.025,.006),dark,weapon,.002)
  muzzle_z=-.28
  grip_z=.015
 else:
  bolt=empty('bolt',weapon)
  box('bolt plate',(.052,.018,-.08),(.006,.024,.065),silver,bolt,.002)
  cyl('bolt handle',(.07,.012,-.04),.008,.034,dark,bolt,'x')
  box('upper shroud',(0,.045,-.28),(.105,.065,.22),sage,weapon)
  for x in [-.054,.054]:
   for z in [-.35,-.31,-.27,-.23]: box('vent',(x,.052,z),(.004,.012,.022),dark,weapon,.001)
  box('short stock',(0,-.015,.19),(.075,.08,.17),dark,weapon)
  box('stock pad',(0,-.015,.275),(.085,.09,.018),sage,weapon,.003)
  cyl('short barrel',(0,.02,-.44),.019,.16,dark,weapon)
  cyl('muzzle collar',(0,.02,-.515),.027,.035,dark,weapon)
  muzzle_z=-.535
  grip_z=.04
 box('grip',(0,-.135,grip_z),(.065,.16,.07),wood if pistol else dark,weapon)
 for x in [-.034,.034]: box('grip panel',(x,-.14,grip_z),(.004,.105,.052),wood if pistol else sage,weapon,.002)
 for x in [-.033,.033]: box('trigger guard side',(x,-.115,-.055),(.006,.008,.08),dark,weapon,.002)
 box('trigger guard front',(0,-.115,-.095),(.07,.008,.006),dark,weapon,.002)
 box('trigger',(0,-.095,-.03),(.006,.038,.008),silver,weapon,.002)
 mag=empty('magazine',weapon)
 mag_z=grip_z if pistol else -.15
 box('magazine body',(0,-.15,mag_z),(.068,.18,.065 if pistol else .09),dark,mag)
 box('magazine base',(0,-.245,mag_z),(.078,.016,.08 if pistol else .1),primary,mag,.003)
 rear_z=.01; front_z=-.235 if pistol else -.38
 for x in [-.021,.021]: box('rear sight upright',(x,.12,rear_z),(.007,.05,.012),dark,weapon,.002)
 box('rear sight bridge',(0,.145,rear_z),(.049,.006,.012),dark,weapon,.002)
 box('front sight post',(0,.105,front_z),(.008,.024,.014),dark,weapon,.002)
 cyl('front sight bead',(0,.12,front_z),.003,.008,red,weapon,'z')
 empty('sight_rear',weapon,(0,.12,rear_z)); empty('sight_front',weapon,(0,.12,front_z)); empty('muzzle',weapon,(0,.02,muzzle_z))
 return root,pivot,weapon,mag,bolt

def key(obj,frames,rot=False):
 for frame,loc,rotation in frames:
  obj.location=p(loc)
  if rot: obj.rotation_euler=(rotation[0],-rotation[2],rotation[1])
  obj.keyframe_insert('location',frame=frame)
  if rot: obj.keyframe_insert('rotation_euler',frame=frame)
 action=obj.animation_data.action; action.name=obj.name+'_Reload'
 track=obj.animation_data.nla_tracks.new(); track.name='Reload'; track.strips.new('Reload',0,action); obj.animation_data.action=None

def animate(pivot,mag,bolt,end):
 def f(t): return round(t*end)
 zero=(0,0,0)
 key(pivot,[(0,zero,zero),(f(.18),(-.055,.065,-.04),(-.04,0,-.16)),(f(.73),(-.055,.065,-.04),(-.04,0,-.16)),(f(.93),(.004,-.003,.002),(.005,0,.012)),(end,zero,zero)],True)
 key(mag,[(0,zero,None),(f(.24),zero,None),(f(.42),(.012,-.13,.01),None),(f(.53),(.012,-.16,.01),None),(f(.75),zero,None),(end,zero,None)])
 key(bolt,[(0,zero,None),(f(.79),zero,None),(f(.86),(0,0,.045),None),(f(.91),zero,None),(end,zero,None)])

def build_expansion(kind):
 root=empty('viewmodel'); equip=empty('equip_pivot',root); pivot=empty('reload_pivot',equip); weapon=empty('weapon',pivot)
 mag=empty('magazine',weapon); bolt=empty('bolt',weapon)
 if kind in ('whip','bat'):
  if kind=='bat':
   cyl('wood handle',(0,-.015,.12),.027,.24,wood,weapon)
   cyl('handle end',(0,-.015,.24),.033,.025,dark,weapon)
   cyl('rounded bat barrel',(0,-.015,-.24),.065,.52,wood,weapon,verts=20)
   bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=10,radius=1,location=p((0,-.015,-.50)))
   tip=bpy.context.object; tip.name='rounded barrel tip'; tip.scale=tuple(abs(v) for v in p((.065,.065,.045))); tip.parent=weapon; tip.data.materials.append(wood)
   empty('strike_tip',weapon,(0,-.015,-.37)); empty('grip_anchor',weapon,(0,-.015,.14))
  else:
   parent=weapon
   for i in range(5):
    segment=empty(f'switch_segment_{i}',parent,(0,0,-.17 if i else .08))
    radius0=.012-(.0095*i/5); radius1=.012-(.0095*(i+1)/5)
    vertices=[]; faces=[]; sides=12
    for z,r in ((.002,radius0),(-.172,radius1)):
     for j in range(sides):
      angle=math.tau*j/sides; irregular=1+.035*math.sin(j*3+i*1.7)
      vertices.append(p((math.cos(angle)*r*irregular,math.sin(angle)*r*irregular,z)))
    for j in range(sides): faces.append((j,(j+1)%sides,(j+1)%sides+sides,j+sides))
    faces.extend([tuple(reversed(range(sides))),tuple(range(sides,sides*2))])
    mesh=bpy.data.meshes.new(f'switch wood {i}'); mesh.from_pydata(vertices,[],faces); mesh.update()
    obj=bpy.data.objects.new(f'switch wood {i}',mesh); bpy.context.collection.objects.link(obj); obj.parent=segment; obj.data.materials.append(wood)
    parent=segment
   empty('strike_tip',parent,(0,0,-.16)); empty('grip_anchor',bpy.data.objects['switch_segment_0'])
  muzzle_z=-.63 if kind=='whip' else -.53
 else:
  if kind=='sniper':
   box('long walnut stock',(0,-.025,.19),(.09,.12,.30),wood,weapon)
   box('receiver',(0,0,-.10),(.10,.11,.34),sage,weapon)
   box('forestock',(0,-.02,-.43),(.09,.09,.35),wood,weapon)
   cyl('long barrel',(0,.025,-.75),.018,.65,dark,weapon)
   cyl('muzzle collar',(0,.025,-1.08),.026,.045,dark,weapon)
   for z in [-.32,.0]:
    for x in [-.038,.038]: box('scope support',(x,.075,z),(.014,.04,.025),dark,weapon)
    tube('scope mount',(0,.12,z),.06,.052,.022,silver,weapon)
   tube('hollow scope',(0,.12,-.16),.054,.044,.38,dark,weapon)
   cyl('scope elevation turret',(0,.18,-.16),.02,.026,dark,weapon,axis='y')
   box('sniper magazine',(0,-.11,-.08),(.065,.14,.10),dark,mag)
   cyl('bolt handle',(.065,.025,-.03),.009,.045,silver,bolt,'x')
   muzzle_z=-1.11; front_z=-.48
  elif kind=='shotgun':
   box('walnut stock',(0,-.025,.19),(.09,.11,.28),wood,weapon)
   box('receiver',(0,0,-.10),(.105,.11,.28),sage,weapon)
   cyl('shotgun barrel',(0,.035,-.51),.027,.65,dark,weapon,verts=16)
   cyl('magazine tube',(0,-.035,-.48),.025,.59,dark,weapon,verts=16)
   box('pump foregrip',(0,-.035,-.37),(.10,.08,.20),wood,bolt)
   box('sight rib',(0,.075,-.48),(.014,.014,.58),dark,weapon,.002)
   box('front sight post',(0,.103,-.72),(.008,.026,.014),dark,weapon,.002)
   cyl('front sight bead',(0,.12,-.72),.004,.008,red,weapon)
   cyl('loading shell',(0,-.08,-.17),.012,.065,red,mag)
   box('pump slide',(.054,-.025,-.20),(.006,.025,.09),silver,bolt)
   muzzle_z=-.84; front_z=-.72
  else:
   box('industrial receiver',(0,0,-.12),(.12,.12,.32),sage,weapon)
   cyl('fuel canister',(0,-.13,-.13),.07,.22,cream,mag,axis='y',verts=20)
   for y in [-.22,-.04]: cyl('canister rim',(0,y,-.13),.073,.018,dark,mag,axis='y',verts=20)
   cyl('nozzle pipe',(0,.02,-.42),.03,.38,dark,weapon,verts=16)
   cyl('wide nozzle',(0,.02,-.63),.05,.08,sage,weapon,verts=16)
   cyl('pilot tip',(0,.02,-.68),.014,.04,red,weapon)
   box('valve slider',(.065,.035,-.10),(.012,.035,.08),silver,bolt)
   muzzle_z=-.71; front_z=-.52
  box('grip',(0,-.13,.06),(.065,.15,.07),wood,weapon)
  empty('sight_rear',weapon,(0,.12,.06)); empty('sight_front',weapon,(0,.12,front_z))
 if kind in ('whip','bat'):
  empty('sight_rear',weapon,(0,.12,.06)); empty('sight_front',weapon,(0,.12,-.30))
 empty('muzzle',weapon,(0,.02,muzzle_z))
 return root,pivot,weapon,mag,bolt

def animation_track(obj,name,frames):
 factor=scene.render.fps/60
 for frame,loc,rotation in frames:
  obj.location=p(loc); obj.rotation_euler=(rotation[0],-rotation[2],rotation[1])
  obj.keyframe_insert('location',frame=frame*factor); obj.keyframe_insert('rotation_euler',frame=frame*factor)
 action=obj.animation_data.action; action.name=obj.name+'_'+name
 track=obj.animation_data.nla_tracks.new(); track.name=name
 strip=track.strips.new(name,0,action); strip.action_frame_start=0; strip.action_frame_end=frames[-1][0]*factor; strip.frame_end=frames[-1][0]*factor
 obj.animation_data.action=None

def contact_location(pivot,rotation,depth):
 bpy.context.view_layer.update()
 inverse=pivot.matrix_world.inverted()
 strike=inverse @ bpy.data.objects['strike_tip'].matrix_world.translation
 grip=inverse @ bpy.data.objects['grip_anchor'].matrix_world.translation
 matrix=Euler((rotation[0],-rotation[2],rotation[1]),'XYZ').to_matrix()
 target=Vector(p((-.235,.235,-depth+.68)))
 offset=target-matrix @ strike
 return (offset.x,offset.z,-offset.y),offset+matrix @ grip,grip

def animate_melee(kind,pivot,end):
 zero=(0,0,0)
 ready=(1.04,0,-.32) if kind=='whip' else (1.13,0,-.22)
 contact=6.6 if kind=='whip' else 10.2/1.2
 wind=3.3 if kind=='whip' else 6/1.2
 follow=15 if kind=='whip' else 21/1.2
 contact_rotation=(.45,.15,.65) if kind=='whip' else (.75,.20,.75)
 contact_pos,contact_grip,grip=contact_location(pivot,contact_rotation,1.4 if kind=='whip' else 1.1)
 follow_rotation=(.85,.20,1.45) if kind=='whip' else (.90,.40,1.45)
 follow_matrix=Euler((follow_rotation[0],-follow_rotation[2],follow_rotation[1]),'XYZ').to_matrix()
 follow_pos=contact_grip-follow_matrix @ grip
 follow_pos=(follow_pos.x,follow_pos.z,-follow_pos.y)
 animation_track(pivot,'Attack',[(0,zero,ready),(wind,(.06,-.03,.03),(ready[0]-.20,.15,ready[2]+.38)),(contact,contact_pos,contact_rotation),(follow,follow_pos,follow_rotation),(end*.72,(-.02,-.01,.01),(.85,.08,.25)),(end,zero,ready)])
 if kind=='whip':
  for i in range(5):
   segment=bpy.data.objects[f'switch_segment_{i}']; base=(0,0,-.17 if i else .08)
   lag=.03*(i+1)
   animation_track(segment,'Attack',[(0,base,zero),(wind,base,(0,-lag,0)),(contact,base,zero),(follow,base,(0,lag*.65,0)),(end*.72,base,(0,-lag*.15,0)),(end,base,zero)])


NEW_WEAPONS=[('carbine',99,28,140),('ak_rifle',129,30,150),('bullpup',123,35,175),('dmr',141,10,50),('lmg',204,60,240),('micro_smg',78,24,168),('pdw',105,40,200),('heavy_pistol',87,9,54),('revolver',168,6,48),('auto_shotgun',159,12,48)]

def build_new(kind):
 root=empty('viewmodel'); equip=empty('equip_pivot',root); pivot=empty('reload_pivot',equip); weapon=empty('weapon',pivot)
 mag=empty('magazine',weapon); bolt=empty('bolt',weapon)
 handgun=kind in ('heavy_pistol','revolver'); compact=kind in ('micro_smg','pdw'); long=kind in ('dmr','lmg')
 length=.24 if handgun else (.29 if compact else .36)
 if kind=='revolver':
  box('lower frame',(0,-.065,-.13),(.10,.025,.20),dark,weapon)
  box('top frame',(0,.076,-.13),(.10,.025,.20),dark,weapon)
  box('rear frame',(0,.005,.015),(.10,.16,.12),dark,weapon)
  box('front frame',(0,.005,-.235),(.10,.16,.05),dark,weapon)
 else:
  box('receiver',(0,0,-.12),(.12 if kind in ('lmg','heavy_pistol') else .10,.105,length),sage if kind!='heavy_pistol' else dark,weapon)
 box('grip',(0,-.12,.035),(.065,.16,.075),wood if kind in ('ak_rifle','revolver') else dark,weapon)
 for x in [-.034,.034]: box('trigger guard',(x,-.105,-.055),(.006,.008,.09),dark,weapon,.002)
 box('trigger guard front',(0,-.08,-.10),(.075,.055,.008),dark,weapon,.002)
 box('trigger guard rear',(0,-.10,-.012),(.075,.015,.008),dark,weapon,.002)
 front=-.23 if handgun else (-.38 if compact else -.55)
 muzzle=-.32 if handgun else (-.48 if compact else (-.98 if kind=='dmr' else -.78))
 barrel_rear=-.16 if handgun else (-.26 if compact else -.42)
 cyl('barrel',(0,.025,(barrel_rear+muzzle)/2),.022 if kind!='auto_shotgun' else .035,abs(muzzle-barrel_rear),dark,weapon)
 cyl('muzzle brake',(0,.025,muzzle),.03 if kind!='auto_shotgun' else .045,.035,dark,weapon)
 empty('muzzle',weapon,(0,.025,muzzle-.02))
 empty('sight_rear',weapon,(0,.12,.06)); empty('sight_front',weapon,(0,.12,front))
 for x in [-.02,.02]: box('rear sight ear',(x,.12,.06),(.006,.035,.012),dark,weapon,.002)
 riser_y=.065 if compact else .077
 riser_z=.04 if kind=='heavy_pistol' else .06
 riser_height=.085 if compact else .055
 riser_depth=.05 if kind=='heavy_pistol' else .04
 box('rear sight riser',(0,riser_y,riser_z),(.055,riser_height,riser_depth),dark,weapon,.002)
 box('front sight post',(0,.105,front),(.007,.025,.012),dark,weapon,.002)
 box('front sight tower',(0,.071,front),(.015,.05,.03),dark,weapon,.002)
 if kind!='revolver': box('bolt plate',(.055,.025,-.08),(.008,.025,.07),silver,bolt,.002)
 if not handgun:
  box('stock neck',(0,-.005,.09),(.075,.07,.18),dark,weapon,.003)
  if kind in ('carbine','dmr','micro_smg'):
   for x in [-.035,.035]:
    box('stock strut',(x,-.005,.23),(.01,.012,.28),dark,weapon,.002)
   box('stock butt',(0,-.015,.37),(.085,.10,.025),dark,weapon,.003)
  else: box('stock',(0,-.015,.25),(.085,.105,.25),wood if kind=='ak_rifle' else sage,weapon)
  box('fore end',(0,-.005,-.36),(.105,.085,.23),wood if kind=='ak_rifle' else sage,weapon)
 if kind=='carbine':
  box('angled foregrip',(0,-.105,-.35),(.045,.14,.05),dark,weapon)
 elif kind=='ak_rifle':
  cyl('exposed gas tube',(0,.07,-.42),.015,.32,dark,weapon)
  box('magazine feed neck',(0,-.07,-.18),(.065,.055,.09),dark,mag,.003)
  for i in range(4): box('curved magazine segment',(0,-.10-i*.045,-.18+i*.014),(.07,.055,.10),dark,mag,.004)
 elif kind=='bullpup':
  box('rear cheek stock',(0,.04,.19),(.10,.11,.28),sage,weapon)
  for x in [-.035,.035]: box('carry bridge support',(x,.09,-.18),(.012,.04,.22),dark,weapon,.003)
  for x in [-.035,.035]: box('carry bridge foot',(x,.06,-.18),(.016,.04,.16),dark,weapon,.002)
  box('rear magazine',(0,-.12,.20),(.07,.17,.10),dark,mag)
 elif kind=='dmr':
  tube('hollow optic',(0,.12,-.20),.05,.04,.30,dark,weapon)
  for z in [-.30,-.10]:
   box('optic foot',(0,.061,z),(.035,.018,.025),dark,weapon,.002)
   tube('optic ring',(0,.12,z),.054,.049,.018,silver,weapon)
  box('cheek rest',(0,.065,.25),(.07,.025,.18),sage,weapon)
  for z in [.19,.30]: box('cheek rest support',(0,.027,z),(.08,.06,.018),dark,weapon,.002)
 elif kind=='lmg':
  box('side ammunition box',(.10,-.10,-.12),(.14,.18,.20),sage,mag)
  cover=empty('feed_cover',weapon); box('feed cover plate',(0,.075,-.12),(.12,.025,.25),dark,cover)
  for x in [-.075,.075]: box('folded bipod leg',(x,-.075,-.48),(.012,.012,.30),dark,weapon,.002)
  for x in [-.055,.055]: box('bipod mounting bracket',(x,-.052,-.40),(.052,.058,.03),dark,weapon,.002)
  for z in [-.30,-.10]: box('carry handle riser',(.075,.12,z),(.012,.09,.012),dark,weapon,.002)
  for z in [-.30,-.10]: box('carry handle foot',(.06,.065,z),(.05,.035,.025),dark,weapon,.002)
  box('carry handle',(.075,.165,-.20),(.012,.012,.21),dark,weapon,.002)
 elif kind=='micro_smg':
  box('grip magazine',(0,-.14,.035),(.06,.18,.065),dark,mag)
  for x in [-.045,.045]: box('wire stock side',(x,.025,.23),(.007,.007,.26),silver,weapon,.002)
 elif kind=='pdw':
  box('horizontal top magazine',(0,.075,-.19),(.07,.035,.31),dark,mag)
  for x in [-.04,.04]: box('oval grip side',(x,-.095,-.31),(.01,.10,.16),dark,weapon,.003)
 elif kind=='heavy_pistol':
  box('wide slide',(0,.065,-.12),(.13,.075,.30),silver,bolt)
  box('underbarrel weight',(0,-.06,-.22),(.11,.05,.16),dark,weapon)
  box('grip magazine',(0,-.14,.035),(.06,.17,.065),dark,mag)
 elif kind=='revolver':
  cyl('cylinder',(0,.005,-.13),.065,.12,dark,mag,verts=24)
  for i in range(6):
   a=math.tau*i/6; cyl('chamber',(.044*math.cos(a),.005+.044*math.sin(a),-.195),.012,.008,silver,mag,verts=12)
  cyl('extractor',(0,.005,-.20),.02,.015,silver,mag)
  box('hammer',(0,.085,.065),(.018,.06,.035),silver,weapon)
  speed=empty('speedloader',weapon); cyl('speedloader body',(0,.005,-.13),.045,.025,silver,speed)
 elif kind=='auto_shotgun':
  cyl('drum magazine',(0,-.13,-.17),.095,.085,dark,mag,axis='x',verts=24)
  box('ventilated shroud',(0,.015,-.42),(.13,.11,.25),sage,weapon)
  for x in [-.067,.067]:
   for z in [-.50,-.45,-.40,-.35]: box('shroud vent',(x,.035,z),(.004,.016,.025),dark,weapon,.001)
 if kind in ('carbine','dmr'): box('box magazine',(0,-.13,-.16),(.07,.17,.10),dark,mag)
 return root,pivot,weapon,mag,bolt

def animate_new(kind,pivot,mag,bolt,end):
 animate(pivot,mag,bolt,end)
 if kind not in ('pdw','lmg','revolver'): return
 mag.animation_data.nla_tracks.remove(mag.animation_data.nla_tracks[0])
 zero=(0,0,0)
 def f(t): return round(t*end)
 if kind=='pdw': moves=[(0,zero,zero),(f(.24),zero,zero),(f(.43),(0,.13,0),zero),(f(.57),(0,.15,0),zero),(f(.77),zero,zero),(end,zero,zero)]
 elif kind=='lmg':
  moves=[(0,zero,zero),(f(.24),zero,zero),(f(.44),(.16,-.08,0),zero),(f(.58),(.16,-.10,0),zero),(f(.78),zero,zero),(end,zero,zero)]
  cover=bpy.data.objects['feed_cover']; key(cover,[(0,zero,zero),(f(.2),zero,zero),(f(.3),zero,(0,0,.9)),(f(.72),zero,(0,0,.9)),(f(.82),zero,zero),(end,zero,zero)],True)
 else:
  moves=[(0,zero,zero),(f(.2),zero,zero),(f(.35),(.08,0,0),(0,0,.7)),(f(.55),(.08,0,0),(0,0,1.5)),(f(.72),(.08,0,0),(0,0,.7)),(f(.85),zero,zero),(end,zero,zero)]
  speed=bpy.data.objects['speedloader']; key(speed,[(0,zero,zero),(f(.35),zero,zero),(f(.5),(.10,-.12,0),zero),(f(.65),(.08,0,0),zero),(f(.78),zero,zero),(end,zero,zero)],True)
 key(mag,moves,True)

parser=argparse.ArgumentParser(); parser.add_argument('--weapons',nargs='+',choices=['rifle','smg','pistol','sniper','shotgun','whip','bat','flamethrower']+[w[0] for w in NEW_WEAPONS])
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
manifest_path=ROOT/'assets/fps/arsenal-manifest.json'
existing=json.loads(manifest_path.read_text(encoding='utf8'))['weapons'] if args.weapons else []
arsenal=[]
for kind,asset,end,ammo,reserve in [('rifle','dongle-rifle-v2',108,30,150),('smg','dongle-smg-v1',90,32,160),('pistol','dongle-pistol-v1',75,12,72),('sniper','dongle-sniper-v1',156,5,25),('shotgun','dongle-shotgun-v1',144,8,40),('whip','dongle-whip-v1',33,0,0),('bat','dongle-bat-v1',40,0,0),('flamethrower','dongle-flamethrower-v1',180,100,300)]+[(k,f'dongle-{k}-v1',e,a,r) for k,e,a,r in NEW_WEAPONS]:
 if args.weapons and kind not in args.weapons: continue
 bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
 scene.render.fps=600 if kind in ('whip','bat') else 60
 scene.frame_end=end*10 if kind in ('whip','bat') else end
 root,pivot,weapon,mag,bolt=build_new(kind) if kind in {w[0] for w in NEW_WEAPONS} else (build_rifle() if kind=='rifle' else (build_compact(kind) if kind in ('smg','pistol') else build_expansion(kind)))
 if kind in ('whip','bat'): animate_melee(kind,pivot,end)
 elif kind in {w[0] for w in NEW_WEAPONS}: animate_new(kind,pivot,mag,bolt,end)
 else: animate(pivot,mag,bolt,end)
 zero=(0,0,0); hidden=(.12,-.95,.15); hidden_rotation=(-.9,.15,.18)
 animation_track(pivot.parent,'Equip',[(0,hidden,hidden_rotation),(11,(.005,.025,0),(.06,0,-.02)),(15,zero,zero)])
 animation_track(pivot.parent,'Holster',[(0,zero,zero),(4,(.025,-.035,.015),(-.08,.02,.025)),(15,hidden,hidden_rotation)])
 scene.frame_set(0)
 points=[o.matrix_world @ Vector(corner) for o in bpy.context.scene.objects if o.type=='MESH' for corner in o.bound_box]
 bounds=[max(v[i] for v in points)-min(v[i] for v in points) for i in range(3)]
 assert all(.01 < size < 1.6 for size in bounds), bounds
 blend=ROOT/'assets/fps'/f'{asset}.blend'; glb=ROOT/'frontend/public/fps-assets'/f'{asset}.glb'
 bpy.context.preferences.filepaths.save_version=0
 bpy.ops.wm.save_as_mainfile(filepath=str(blend))
 build_glb=glb.with_suffix('.build.glb')
 bpy.ops.export_scene.gltf(filepath=str(build_glb),export_format='GLB',export_yup=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_apply=True)
 with build_glb.open('rb') as fh:
  header=fh.read(20); length=struct.unpack_from('<I',header,12)[0]; data=json.loads(fh.read(length).decode('utf8'))
 nodes=[n.get('name','') for n in data['nodes']]
 assert {'viewmodel','reload_pivot','weapon','magazine','bolt','muzzle','sight_rear','sight_front'} <= set(nodes)
 assert not any(any(part in name.lower() for part in ('hand_right','hand_support','finger','wrist','sleeve')) for name in nodes+[m.get('name','') for m in data.get('meshes',[])])
 triangles=sum(data['accessors'][prim['indices']]['count']//3 for mesh in data.get('meshes',[]) for prim in mesh['primitives'] if 'indices' in prim)
 animations=[{'name':a['name'],'duration_seconds':max((data['accessors'][s['input']].get('max',[0])[0] for s in a['samplers']),default=0)} for a in data.get('animations',[])]
 expected={'Equip':.25,'Holster':.25,'Attack':end/60} if kind in ('whip','bat') else {'Equip':.25,'Holster':.25,'Reload':end/60}
 assert len(animations)==len(expected) and {a['name'] for a in animations}==set(expected), animations
 assert all(abs(a['duration_seconds']-expected[a['name']])<.001 for a in animations), animations
 targets={a['name']:{nodes[c['target']['node']] for c in a['channels']} for a in data['animations']}
 assert targets['Equip']=={'equip_pivot'} and targets['Holster']=={'equip_pivot'}, targets
 if kind in ('whip','bat'):
  assert targets['Attack'] <= ({'reload_pivot'} | {f'switch_segment_{i}' for i in range(5)}) and 'reload_pivot' in targets['Attack'], targets
 build_glb.replace(glb)
 manifest={'bounds_blender_meters':bounds,'triangles':triangles,'materials':len(data.get('materials',[])),'bytes':glb.stat().st_size,'nodes':nodes,'animations':animations}
 if kind=='rifle': (ROOT/'assets/fps/rifle-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
 arsenal.append({'id':kind,'asset_id':asset,'path':f'/fps-assets/{asset}.glb','magazine_capacity':ammo,'reserve_ammo':reserve,'reload_seconds':0 if kind in ('whip','bat') else end/60,**({'attack_seconds':end/60} if kind in ('whip','bat') else {}),'sight_rear':[0,.12,.07 if kind=='rifle' else (.01 if kind in ('smg','pistol') else .06)],'sight_front':[0,.12,-.58 if kind=='rifle' else (-.38 if kind=='smg' else (-.235 if kind=='pistol' else {'sniper':-.48,'shotgun':-.72,'whip':-.30,'bat':-.30,'flamethrower':-.52,**{k:(-.23 if k in ('heavy_pistol','revolver') else (-.38 if k in ('micro_smg','pdw') else -.55)) for k,_,_,_ in NEW_WEAPONS}}[kind]))],**manifest})
if args.weapons:
 updates={entry['id']:entry for entry in arsenal}
 assert len({entry['id'] for entry in existing})==len(existing)
 arsenal=[updates.get(entry['id'],entry) for entry in existing]+[entry for entry in arsenal if entry['id'] not in {old['id'] for old in existing}]
manifest_path.write_text(json.dumps({'weapons':arsenal},indent=2),encoding='utf8')
print('ARSENAL',json.dumps(arsenal))

