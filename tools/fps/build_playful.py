import bpy, math, json, struct
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[2]
scene=bpy.context.scene
scene.render.fps=60

def p(v): return (v[0],-v[2],v[1])
def mat(name,color,metal=0,emission=0):
 m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
 bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); bs.inputs['Base Color'].default_value=(*color,1); bs.inputs['Metallic'].default_value=metal; bs.inputs['Roughness'].default_value=.38
 if emission: bs.inputs['Emission Color'].default_value=(*color,1); bs.inputs['Emission Strength'].default_value=emission
 return m
wood=mat('Honey wood',(.42,.20,.07)); cream=mat('Warm ivory',(.88,.78,.56)); jade=mat('Jade',(.055,.43,.30),.3); brass=mat('Antique brass',(.7,.42,.12),.65); glow=mat('Firefly glow',(.65,1,.32),.1,2); dark=mat('Dark walnut',(.16,.065,.025)); copper=mat('Copper',(.7,.25,.10),.65)
def empty(name,parent=None,loc=(0,0,0)):
 o=bpy.data.objects.new(name,None); bpy.context.collection.objects.link(o); o.parent=parent; o.location=p(loc); return o
def sphere(name,loc,scale,material,parent):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=12,location=p(loc)); o=bpy.context.object; o.name=name; o.scale=(scale[0],scale[2],scale[1]); o.parent=parent; o.data.materials.append(material); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); return o
def rod(name,a,b,r,material,parent):
 a,b=Vector(p(a)),Vector(p(b)); d=b-a
 bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=r,depth=d.length,location=(a+b)/2); o=bpy.context.object; o.name=name; o.rotation_euler=d.to_track_quat('Z','Y').to_euler(); o.parent=parent; o.data.materials.append(material); return o
def ring(name,center,outer,inner,depth,material,parent):
 verts=[]; faces=[]; n=48
 for z in [-depth/2,depth/2]:
  for rad in [outer,inner]:
   for i in range(n):
    a=math.tau*i/n; verts.append(p((center[0]+rad*math.cos(a),center[1]+rad*math.sin(a),center[2]+z)))
 for i in range(n):
  j=(i+1)%n; faces.extend([(i,j,2*n+j,2*n+i),(n+j,n+i,3*n+i,3*n+j),(i,n+i,n+j,j),(2*n+j,3*n+j,3*n+i,2*n+i)])
 mesh=bpy.data.meshes.new(name); mesh.from_pydata(verts,[],faces); mesh.update(); o=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(o); o.parent=parent; o.data.materials.append(material); return o
def track(o,name,frames):
 for f,loc,rot in frames:
  o.location=p(loc); o.rotation_euler=(rot[0],-rot[2],rot[1]); o.keyframe_insert('location',frame=f); o.keyframe_insert('rotation_euler',frame=f)
 a=o.animation_data.action; a.name=o.name+'_'+name; t=o.animation_data.nla_tracks.new(); t.name=name; s=t.strips.new(name,0,a); s.action_frame_start=0; s.action_frame_end=frames[-1][0]; s.frame_end=frames[-1][0]; o.animation_data.action=None

def string_track(o, tip):
 start=Vector(p(tip)); initial_length=None
 for frame, amount in [(0,0),(30,.5),(60,1)]:
  end=Vector(p((0,0,-.12+.16*amount))); delta=end-start
  if initial_length is None: initial_length=delta.length
  o.location=(start+end)/2; o.rotation_euler=delta.to_track_quat('Z','Y').to_euler(); o.scale=(1,1,delta.length/initial_length)
  for prop in ('location','rotation_euler','scale'): o.keyframe_insert(prop,frame=frame)
 action=o.animation_data.action; action.name=o.name+'_Draw'; track=o.animation_data.nla_tracks.new(); track.name='Draw'; strip=track.strips.new('Draw',0,action); strip.action_frame_start=0; strip.action_frame_end=60; strip.frame_end=60; o.animation_data.action=None

def make(kind):
 root=empty('viewmodel'); equip=empty('equip_pivot',root); pivot=empty('reload_pivot',equip); weapon=empty('weapon',pivot); mag=empty('magazine',weapon); bolt=empty('bolt',weapon)
 empty('muzzle',weapon,(0,.02,-.57)); empty('sight_rear',weapon,(0,.12,.04)); empty('sight_front',weapon,(0,.12,-.45))
 if kind=='bow':
  rod('wrapped handle',(0,-.13,-.23),(0,.12,-.23),.035,wood,weapon)
  for y in [-.08,-.035,.01,.055]: ring('ivory grip band',(0,y,-.23),.037,.032,.014,cream,weapon)
  for side in [-1,1]:
   pts=[(0,side*.10,-.23),(.025,side*.23,-.30),(.04,side*.38,-.42),(.035,side*.47,-.50)]
   for i in range(3): rod('curved limb',pts[i],pts[i+1],.023-i*.005,wood,weapon)
   sphere('jade limb tip',pts[-1],(.022,.027,.022),jade,weapon)
  draw=empty('bow_draw',weapon)
  for side in [-1,1]:
   tip=(.035,side*.47,-.50); string=rod('bowstring_top' if side==1 else 'bowstring_bottom',tip,(0,0,-.12),.004,cream,weapon); string_track(string,tip)
  rod('arrow shaft',(0,0,-.62),(0,0,-.03),.008,wood,draw); rod('arrow tip',(0,0,-.70),(0,0,-.62),.014,brass,draw)
  for side in [-1,1]: rod('arrow feather',(0,0,-.09),(side*.035,.025,-.02),.008,jade,draw)
  track(draw,'Draw',[(0,(0,0,0),(0,0,0)),(60,(0,0,.16),(0,0,0))])
 elif kind=='ricochet_disc':
  ring('jade throwing ring',(0,0,-.30),.24,.125,.055,jade,weapon); ring('outer brass rim',(0,0,-.30),.25,.235,.06,brass,weapon); ring('inner brass rim',(0,0,-.30),.135,.122,.065,brass,weapon)
  for i in range(3):
   a=math.tau*i/3; x=.19*math.cos(a); y=.19*math.sin(a); sphere('glowing notch %d'%i,(x,y,-.265),(.026,.026,.012),glow,weapon)
  rod('handle',(0,-.17,-.27),(0,-.32,-.20),.024,wood,weapon)
 else:
  sphere('round seed shell',(0,-.01,-.27),(.19,.22,.18),cream,weapon)
  for i in range(8):
   a=math.tau*i/8; x=.19*math.cos(a); z=-.27+.18*math.sin(a); rod('seed seam',(x,-.12,z),(x,.10,z),.006,wood,weapon)
  sphere('jade leaf',(.055,.23,-.27),(.08,.018,.04),jade,weapon); rod('copper fuse',(0,.20,-.27),(.025,.31,-.30),.014,copper,weapon); sphere('fuse spark',(.025,.32,-.30),(.022,.022,.022),glow,weapon)
 z=(0,0,0); track(pivot,'Reload',[(0,z,z),(16,(.02,-.04,0),(.10,0,.15)),(44,(.02,-.04,0),(.10,0,.15)),(60,z,z)])
 hidden=(.12,-.95,.15); rot=(-.9,.15,.18)
 track(equip,'Equip',[(0,hidden,rot),(11,(.005,.025,0),(.06,0,-.02)),(15,z,z)])
 track(equip,'Holster',[(0,z,z),(4,(.025,-.035,.015),(-.08,.02,.025)),(15,hidden,rot)])
 return root

manifest=[]
for kind in ['bow','ricochet_disc','lob_bomb']:
 bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False); scene.frame_set(0); scene.frame_end=60
 root=make(kind); scene.frame_set(0); bpy.context.view_layer.update()
 asset='dongle-'+kind+'-v1'; blend=ROOT/'assets/fps'/f'{asset}.blend'; glb=ROOT/'frontend/public/fps-assets'/f'{asset}.glb'
 bpy.context.preferences.filepaths.save_version=0; bpy.ops.wm.save_as_mainfile(filepath=str(blend)); bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',export_yup=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_apply=True)
 with glb.open('rb') as f:
  header=f.read(20); data=json.loads(f.read(struct.unpack_from('<I',header,12)[0]))
 nodes=[n.get('name','') for n in data['nodes']]; animations=[{'name':a['name'],'duration_seconds':max(data['accessors'][s['input']]['max'][0] for s in a['samplers']),'targets':sorted({nodes[c['target']['node']] for c in a['channels']})} for a in data['animations']]
 triangles=sum(data['accessors'][v['indices']]['count']//3 for m in data['meshes'] for v in m['primitives'] if 'indices' in v)
 manifest.append({'id':kind,'asset_id':asset,'path':'/fps-assets/'+asset+'.glb','triangles':triangles,'bytes':glb.stat().st_size,'nodes':nodes,'animations':animations})
 # Isolated proof render, added only after saving and exporting the model.
 for obj in scene.objects:
  if obj.animation_data:
   for nla in obj.animation_data.nla_tracks:
    if nla.name != 'Draw': nla.mute=True
 bpy.ops.object.camera_add(location=(1.35,-2.0,1.1)); camera=bpy.context.object; camera.rotation_euler=(Vector((0,.28,0))-camera.location).to_track_quat('-Z','Y').to_euler(); camera.data.type='ORTHO'; camera.data.ortho_scale=1.35; scene.camera=camera
 bpy.ops.object.light_add(type='AREA',location=(1,-1,2)); bpy.context.object.data.energy=450; bpy.context.object.data.shape='DISK'; bpy.context.object.data.size=3
 scene.world.color=(.18,.18,.18); scene.render.engine='CYCLES'; scene.cycles.samples=24; scene.render.resolution_x=600; scene.render.resolution_y=600; scene.render.resolution_percentage=100; scene.render.image_settings.file_format='PNG'; scene.render.filepath=str(ROOT/'.audit'/('fps-playful-'+kind+'.png')); bpy.ops.render.render(write_still=True)
 if kind=='bow':
  for frame in (0,30,60):
   scene.frame_set(frame); scene.render.filepath=str(ROOT/'.audit'/('fps-playful-bow-%d.png'%frame)); bpy.ops.render.render(write_still=True)
(ROOT/'assets/fps/playful-manifest.json').write_text(json.dumps({'weapons':manifest},indent=2),encoding='utf8')
print('PLAYFUL COMPLETE',json.dumps(manifest))


