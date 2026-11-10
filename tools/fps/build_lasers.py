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
def key(obj,frames,rot=False):
 for frame,loc,rotation in frames:
  obj.location=p(loc)
  if rot: obj.rotation_euler=(rotation[0],-rotation[2],rotation[1])
  obj.keyframe_insert('location',frame=frame)
  if rot: obj.keyframe_insert('rotation_euler',frame=frame)
 action=obj.animation_data.action; action.name=obj.name+'_Reload'
 track=obj.animation_data.nla_tracks.new(); track.name='Reload'; track.strips.new('Reload',0,action); obj.animation_data.action=None

def animation_track(obj,name,frames):
 factor=scene.render.fps/60
 for frame,loc,rotation in frames:
  obj.location=p(loc); obj.rotation_euler=(rotation[0],-rotation[2],rotation[1])
  obj.keyframe_insert('location',frame=frame*factor); obj.keyframe_insert('rotation_euler',frame=frame*factor)
 action=obj.animation_data.action; action.name=obj.name+'_'+name
 track=obj.animation_data.nla_tracks.new(); track.name=name
 strip=track.strips.new(name,0,action); strip.action_frame_start=0; strip.action_frame_end=frames[-1][0]*factor; strip.frame_end=frames[-1][0]*factor
 obj.animation_data.action=None

SPECS=[("laser_pistol",72,18,90,.32), ("laser_smg",90,36,180,.48), ("laser_carbine",96,28,140,.67), ("laser_rifle",108,30,150,.78), ("laser_marksman",126,12,60,.84), ("laser_sniper",156,5,25,1.03), ("laser_scattergun",144,8,40,.67), ("laser_lmg",192,72,288,.78), ("laser_lance",150,6,36,1.0), ("laser_repeater",102,20,100,.64)]
colors=[(.05,.8,1),(.4,1,.5),(1,.65,.1),(.1,.8,1),(.6,.35,1),(.4,.65,1),(1,.25,.2),(1,.7,.12),(.15,1,.8),(.95,.3,.75)]
def emission(i):
 m=mat("Energy %02d"%i,colors[i],.1,.25); bs=next(n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED"); bs.inputs["Emission Color"].default_value=(*colors[i],1); bs.inputs["Emission Strength"].default_value=2; return m
def make(i,kind,length):
 root=empty("viewmodel"); equip=empty("equip_pivot",root); pivot=empty("reload_pivot",equip); weapon=empty("weapon",pivot); mag=empty("magazine",weapon); bolt=empty("bolt",weapon); glow=emission(i)
 box("chassis",(0,0,-.13),(.11,.105,.34),sage,weapon); box("lower frame",(0,-.058,-.10),(.09,.035,.27),dark,weapon); box("grip",(0,-.13,.035),(.065,.16,.075),dark,weapon)
 box("receiver panel",(.056,.01,-.14),(.006,.065,.20),cream,weapon,.002); box("bolt slide",(-.057,.012,-.09),(.008,.035,.09),dark,bolt,.002)
 if i!=0:
  box("stock neck",(0,-.005,.12),(.07,.07,.16),dark,weapon)
  if i==1:
   for x in [-.035,.035]: box("wire stock",(x,-.005,.25),(.01,.012,.25),cream,weapon,.002)
   box("stock butt",(0,-.005,.375),(.08,.09,.025),dark,weapon)
  else: box("shoulder stock",(0,-.015,.23),(.085,.10,.22),cream,weapon)
 front=-length+.12; barrelstart=-.29
 cyl("emitter barrel",(0,.01,(barrelstart-length)/2),.028,length+barrelstart,dark,weapon,verts=6 if i==3 else 16)
 tube("emitter rim",(0,.01,-length),.042,.024,.035,cream,weapon)
 cyl("emitter core",(0,.01,-length+.006),.018,.008,glow,weapon)
 empty("muzzle",weapon,(0,.01,-length-.02))
 if i==0:
  for x in [-.045,.045]: box("triangular emitter prong",(x,.01,-.29),(.015,.06,.12),cream,weapon)
 elif i==1: tube("vertical ring",(0,.01,-.43),.065,.048,.035,glow,weapon)
 elif i==2:
  box("wedge fore end",(0,-.01,-.35),(.09,.09,.19),cream,weapon); box("top spine",(0,.065,-.19),(.04,.025,.28),glow,weapon)
 elif i==3:
  for x in [-.05,.05]: box("separated rail",(x,.01,-.43),(.012,.025,.31),glow,weapon)
 elif i==4:
  for x in [-.04,.04]: box("twin lower rail",(x,-.048,-.45),(.014,.014,.32),glow,weapon)
 elif i==5:
  for z in [-.38,-.53,-.68,-.83]: cyl("barrel segment",(0,.01,z),.038,.045,cream,weapon)
 elif i==6:
  box("array housing",(0,.01,-.48),(.20,.09,.25),cream,weapon)
  for x in [-.075,-.025,.025,.075]:
   for y in [-.015,.035]: cyl("array aperture",(x,y,-.612),.012,.012,glow,weapon)
 elif i==7:
  box("heavy chassis",(0,0,-.32),(.16,.14,.26),cream,weapon)
  for z in [-.42,-.37,-.32,-.27]: box("heat fin",(0,.085,z),(.17,.025,.012),dark,weapon)
 elif i==8:
  for x in [-.045,.045]: box("lance fork",(x,.01,-.78),(.016,.035,.40),cream,weapon); box("fork energy",(x,.03,-.78),(.008,.006,.34),glow,weapon,.001)
 elif i==9:
  cyl("raised chamber",(0,.06,-.19),.065,.08,cream,weapon,axis="x",verts=24); cyl("chamber light",(.045,.06,-.19),.044,.012,glow,weapon,axis="x",verts=24)
  for x in [-.045,.045]: box("loop side",(x,-.12,-.15),(.012,.012,.18),cream,weapon); box("loop base",(x,-.16,-.15),(.012,.085,.012),cream,weapon)
 if i==7:
  cyl("side cell",(.09,-.035,-.13),.065,.10,glow,mag,axis="x",verts=20); box("cell collar",(.057,-.035,-.13),(.025,.09,.10),dark,mag)
 elif i==2:
  box("top cell",(0,.066,-.15),(.05,.04,.13),glow,mag); box("cell cap",(0,.085,-.15),(.055,.01,.14),dark,mag)
 else:
  box("energy cell",(0,-.115,-.16),(.065,.12,.09),glow,mag); box("cell base",(0,-.18,-.16),(.073,.018,.10),dark,mag)
 rear=.06
 if i in (4,5):
  tube("hollow optic",(0,.12,-.18),.05,.039,.28 if i==4 else .36,dark,weapon)
  for z in [-.27,-.09]:
   for x in [-.035,.035]: box("optic support",(x,.071,z),(.015,.05,.025),dark,weapon,.002)
   tube("optic mount",(0,.12,z),.054,.049,.018,cream,weapon)
 else:
  box("rear sight base",(0,.075,rear),(.05,.05,.03),dark,weapon,.002)
  for x in [-.02,.02]: box("rear sight ear",(x,.12,rear),(.008,.04,.012),dark,weapon,.002)
  box("front tower",(0,.066,front),(.018,.075,.025),dark,weapon,.002); box("front bead",(0,.115,front),(.008,.015,.012),glow,weapon,.002)
 empty("sight_rear",weapon,(0,.12,rear)); empty("sight_front",weapon,(0,.12,front))
 return root,pivot,mag,bolt
manifest_path=ROOT/"assets/fps/arsenal-manifest.json"
original=json.loads(manifest_path.read_text(encoding="utf8"))["weapons"]
assert len({e["id"] for e in original})==len(original)
new=[]
for i,(kind,end,ammo,reserve,length) in enumerate(SPECS):
 bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete(use_global=False); scene.render.fps=60; scene.frame_end=end
 root,pivot,mag,bolt=make(i,kind,length); zero=(0,0,0); f=lambda t:round(t*end)
 motion=(.16,0,0) if i in (1,4,7) else ((0,.15,0) if i in (2,5,9) else (0,-.16,0))
 key(pivot,[(0,zero,zero),(f(.2),(-.025,.02,0),(0,0,-.08)),(f(.75),(-.025,.02,0),(0,0,-.08)),(end,zero,zero)],True)
 key(mag,[(0,zero,None),(f(.22),zero,None),(f(.4),motion,None),(f(.55),motion,None),(f(.78),zero,None),(end,zero,None)])
 hidden=(.12,-.95,.15); rot=(-.9,.15,.18)
 animation_track(pivot.parent,"Equip",[(0,hidden,rot),(11,(.005,.025,0),(.06,0,-.02)),(15,zero,zero)])
 animation_track(pivot.parent,"Holster",[(0,zero,zero),(4,(.025,-.035,.015),(-.08,.02,.025)),(15,hidden,rot)])
 scene.frame_set(0); bpy.context.view_layer.update()
 points=[o.matrix_world @ Vector(c) for o in scene.objects if o.type=="MESH" for c in o.bound_box]; bounds=[max(v[j] for v in points)-min(v[j] for v in points) for j in range(3)]
 asset="dongle-"+kind+"-v1"; blend=ROOT/"assets/fps"/(asset+".blend"); glb=ROOT/"frontend/public/fps-assets"/(asset+".glb"); tmp=glb.with_suffix(".build.glb")
 bpy.context.preferences.filepaths.save_version=0; bpy.ops.wm.save_as_mainfile(filepath=str(blend)); bpy.ops.export_scene.gltf(filepath=str(tmp),export_format="GLB",export_yup=True,export_animations=True,export_animation_mode="NLA_TRACKS",export_apply=True)
 with tmp.open("rb") as fh:
  header=fh.read(20); assert header[:4]==b"glTF"; size=struct.unpack_from("<I",header,12)[0]; data=json.loads(fh.read(size))
 nodes=[n.get("name","") for n in data["nodes"]]; assert {"viewmodel","equip_pivot","reload_pivot","weapon","magazine","bolt","muzzle","sight_rear","sight_front"} <= set(nodes)
 animations=[{"name":a["name"],"duration_seconds":max(data["accessors"][s["input"]].get("max",[0])[0] for s in a["samplers"])} for a in data["animations"]]; expected={"Reload":end/60,"Equip":.25,"Holster":.25}; assert {a["name"] for a in animations}==set(expected); assert all(abs(a["duration_seconds"]-expected[a["name"]])<.001 for a in animations)
 targets={a["name"]:{nodes[c["target"]["node"]] for c in a["channels"]} for a in data["animations"]}; assert targets["Equip"]==targets["Holster"]=={"equip_pivot"}
 triangles=sum(data["accessors"][p["indices"]]["count"]//3 for m in data["meshes"] for p in m["primitives"] if "indices" in p); tmp.replace(glb)
 new.append({"id":kind,"asset_id":asset,"path":"/fps-assets/"+asset+".glb","magazine_capacity":ammo,"reserve_ammo":reserve,"reload_seconds":end/60,"sight_rear":[0,.12,.06],"sight_front":[0,.12,-length+.12],"bounds_blender_meters":bounds,"triangles":triangles,"materials":len(data.get("materials",[])),"bytes":glb.stat().st_size,"nodes":nodes,"animations":animations})
 print("BUILT",kind,triangles,glb.stat().st_size,flush=True)
ids={s[0] for s in SPECS}; base=[e for e in original if e["id"] not in ids]; assert len(base)==18
manifest_path.write_text(json.dumps({"weapons":base+new},indent=2),encoding="utf8")
print("COMPLETE",len(base),len(new),flush=True)
