import bpy, math, json, struct
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[2]
S=bpy.context.scene; S.render.fps=60

def p(v): return (v[0],-v[2],v[1])
def mat(n,c,m=0):
 x=bpy.data.materials.new(n); x.diffuse_color=(*c,1); x.use_nodes=True; b=next(n for n in x.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value=(*c,1); b.inputs['Metallic'].default_value=m; b.inputs['Roughness'].default_value=.32; return x
wood=mat('warm laminated wood',(.38,.17,.055)); cream=mat('cream cord',(.86,.75,.53)); jade=mat('sage jade',(.09,.38,.27),.25); brass=mat('warm brass',(.67,.39,.12),.7); dark=mat('dark wrap',(.12,.055,.025))
def empty(n,par=None,loc=(0,0,0)):
 o=bpy.data.objects.new(n,None); bpy.context.collection.objects.link(o); o.parent=par; o.location=p(loc); return o
def mesh(n,verts,faces,material,par,bevel=0):
 m=bpy.data.meshes.new(n); m.from_pydata([p(v) for v in verts],[],faces); m.update(); o=bpy.data.objects.new(n,m); bpy.context.collection.objects.link(o); o.parent=par; o.data.materials.append(material)
 if bevel:
  mod=o.modifiers.new('soft edges','BEVEL'); mod.width=bevel; mod.segments=3
  o.modifiers.new('weighted normals','WEIGHTED_NORMAL')
 return o
def rod(n,a,b,r,material,par):
 a,b=Vector(p(a)),Vector(p(b)); d=b-a; bpy.ops.mesh.primitive_cylinder_add(vertices=16,radius=r,depth=d.length,location=(a+b)/2); o=bpy.context.object; o.name=n; o.rotation_euler=d.to_track_quat('Z','Y').to_euler(); o.parent=par; o.data.materials.append(material); return o
def sphere(n,loc,scale,material,par):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=16,location=p(loc)); o=bpy.context.object; o.name=n; o.scale=(scale[0],scale[2],scale[1]); o.parent=par; o.data.materials.append(material); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); bpy.ops.object.shade_smooth(); return o
def limb(n,side,par,material,offset=0):
 verts=[]; faces=[]; N=24
 for i in range(N+1):
  t=i/N; y=side*(.045+.375*t); z=-.24-.12*math.sin(math.pi*t*.8)+.055*t**4+offset; w=.018*(1-.70*t); thick=.012*(1-.55*t)
  for x,dz in [(-w,-thick),(w,-thick),(w,thick),(-w,thick)]: verts.append((x,y,z+dz))
 for i in range(N):
  for j in range(4): faces.append((4*i+j,4*i+(j+1)%4,4*(i+1)+(j+1)%4,4*(i+1)+j))
 faces.extend([(3,2,1,0),(4*N,4*N+1,4*N+2,4*N+3)])
 return mesh(n,verts,faces,material,par,.004)
def ring(n,outer,inner,depth,material,par,notches=False):
 V=[]; F=[]; N=96
 for z in [-depth/2,depth/2]:
  for rad in [outer,inner]:
   for i in range(N):
    a=math.tau*i/N; rr=rad
    if notches and rad==outer:
     for center,width,cut in [(0.35,.15,.018),(2.45,.11,.013),(4.72,.18,.021)]:
      delta=abs((a-center+math.pi)%math.tau-math.pi); rr-=cut*max(0,1-delta/width)
    V.append((rr*math.cos(a),rr*math.sin(a),-.30+z))
 for i in range(N):
  j=(i+1)%N; F.extend([(i,j,2*N+j,2*N+i),(N+j,N+i,3*N+i,3*N+j),(i,N+i,N+j,j),(2*N+j,3*N+j,3*N+i,2*N+i)])
 return mesh(n,V,F,material,par,.003)
def clip(o,name,keys):
 for f,loc,rot in keys:
  o.location=p(loc); o.rotation_euler=(rot[0],-rot[2],rot[1]); o.keyframe_insert('location',frame=f); o.keyframe_insert('rotation_euler',frame=f)
 action=o.animation_data.action; action.name=o.name+'_'+name; t=o.animation_data.nla_tracks.new(); t.name=name; st=t.strips.new(name,0,action); st.action_frame_start=0; st.action_frame_end=keys[-1][0]; st.frame_end=keys[-1][0]; o.animation_data.action=None

def bake(o,name,keys):
 for frame,loc,rot,scale in keys:
  o.location=loc; o.rotation_euler=rot; o.scale=scale
  for prop in ('location','rotation_euler','scale'): o.keyframe_insert(prop,frame=frame)
 a=o.animation_data.action; a.name=o.name+'_'+name; t=o.animation_data.nla_tracks.new(); t.name=name; st=t.strips.new(name,0,a); st.action_frame_start=0; st.action_frame_end=60; st.frame_end=60; o.animation_data.action=None

def make(kind):
 root=empty('viewmodel'); equip=empty('equip_pivot',root); reload=empty('reload_pivot',equip); action=empty('action_pivot',reload); weapon=empty('weapon',action)
 for n in ['magazine','bolt']: empty(n,weapon)
 empty('muzzle',weapon,(0,.02,-.57))
 empty('sight_rear',weapon,(0,.12,.04)); empty('sight_front',weapon,(0,.12,-.45))
 z=(0,0,0)
 if kind=='bow':
  rod('compact wrapped grip',(.030,-.055,-.24),(.030,.055,-.24),.021,dark,weapon)
  rod('arrow_rest',(.001,-.009,-.24),(.030,-.009,-.24),.003,brass,weapon)
  for y in [-.045,-.025,-.005,.015,.035]: rod('grip binding',(.009,y,-.24),(.051,y+.015,-.24),.0025,cream,weapon)
  for side in [-1,1]:
   label='upper' if side==1 else 'lower'; l=empty('bow_limb_'+label,weapon); limb('laminated limb '+label,side,l,wood); limb('ivory laminate '+label,side,l,cream,-.014)
   tip=empty('bow_tip_'+label,l,(0,side*.42,-.305)); sphere('brass tip '+label,(0,side*.42,-.305),(.014,.016,.014),brass,l)
   pivot=Vector(p((0,0,-.24))); l.location=pivot
   for child in l.children:
    if child.type=='MESH' and child.name.startswith(('laminated limb','ivory laminate')):
     for v in child.data.vertices: v.co-=pivot
    else: child.location-=pivot
  draw=empty('bow_draw',weapon); arrow=empty('arrow_visual',draw); empty('arrow_nock',arrow,(0,0,-.04))
  rod('single arrow shaft',(0,0,-.04),(0,0,-.61),.005,wood,arrow)
  mesh('wedge arrowhead',[(-.025,0,-.61),(.025,0,-.61),(0,.009,-.61),(0,0,-.69)],[(0,1,3),(1,2,3),(2,0,3),(0,2,1)],brass,arrow,.001)
  for s in [-1,1]: mesh('fletching',[(0,0,-.06),(s*.024,.015,-.08),(s*.024,.015,-.15),(0,0,-.13)],[(0,1,2,3)],jade,arrow,.001)
  clip(draw,'Draw',[(0,z,z),(60,(0,0,.20),z)])
  for side in [-1,1]:
   label='upper' if side==1 else 'lower'; l=bpy.data.objects['bow_limb_'+label]; keys=[]; strings=[]; obj=rod('bowstring_'+('top' if side==1 else 'bottom'),(0,side*.42,-.305),(0,0,-.04),.0023,cream,weapon)
   length=(Vector(p((0,0,-.04)))-Vector(p((0,side*.42,-.305)))).length
   for f in range(61):
    t=f/60; ease=t*t*(3-2*t); angle=side*.14*ease
    l.rotation_euler=(angle,0,0); bpy.context.view_layer.update(); tip=l.matrix_local @ (Vector(p((0,side*.42,-.305)))-Vector(p((0,0,-.24)))); end=Vector(p((0,0,-.04+.20*ease))); d=end-tip
    keys.append((f,Vector(p((0,0,-.24))),(angle,0,0),(1,1,1))); strings.append((f,(tip+end)/2,d.to_track_quat('Z','Y').to_euler(),(1,1,d.length/length)))
   bake(l,'Draw',keys); bake(obj,'Draw',strings)
  clip(action,'BowRelease',[(0,z,z),(4,(0,0,-.018),(.025,0,0)),(8,(0,0,.006),(-.012,0,0)),(15,z,z)])
 elif kind=='ricochet_disc':
  ring('jade notched chakram',.16,.108,.029,jade,weapon,True); ring('brass outer edge',.157,.149,.034,brass,weapon,True); ring('brass inner edge',.115,.108,.034,brass,weapon)
 else:
  sphere('round jade grenade',(0,0,-.30),(.112,.108,.108),jade,weapon)
  for i in range(6):
   a=math.tau*i/6
   for j in range(12):
    u=-1.05+2.1*j/12; v=-1.05+2.1*(j+1)/12
    def seam(t): return (.113*math.cos(t)*math.cos(a), .109*math.sin(t), -.30+.109*math.cos(t)*math.sin(a))
    rod('shell seam',seam(u),seam(v),.0015,brass,weapon)
  rod('brass cap',(0,.09,-.30),(0,.128,-.30),.032,brass,weapon); rod('short fuse',(0,.128,-.30),(.012,.16,-.30),.007,dark,weapon); sphere('fuse tip',(.012,.16,-.30),(.008,.008,.008),cream,weapon)
 if kind!='bow':
  clip(action,'Throw',[(0,z,z),(12,(.035,-.02,.09),(-.22,.18,.14)),(19,(.055,-.035,.13),(-.34,.22,.20)),(24,(-.025,.025,-.16),(.20,-.12,-.12)),(31,(-.04,-.01,-.22),(.28,-.15,-.18)),(43,(.10,-.38,.07),(-.40,.18,.22)),(52,(.02,-.12,.02),(-.14,.05,.05)),(60,z,z)])
 clip(reload,'Reload',[(0,z,z),(16,(.02,-.04,0),(.1,0,.15)),(44,(.02,-.04,0),(.1,0,.15)),(60,z,z)])
 hidden=(.12,-.95,.15); rot=(-.9,.15,.18)
 clip(equip,'Equip',[(0,hidden,rot),(11,(.005,.025,0),(.06,0,-.02)),(15,z,z)]); clip(equip,'Holster',[(0,z,z),(4,(.025,-.035,.015),(-.08,.02,.025)),(15,hidden,rot)])
 return root

manifest=[]
for kind in ['bow','ricochet_disc','lob_bomb']:
 bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False); S.frame_set(0); S.frame_end=60; make(kind); S.frame_set(0); bpy.context.view_layer.update()
 asset='dongle-'+kind+'-v2'; blend=ROOT/'assets/fps'/f'{asset}.blend'; glb=ROOT/'frontend/public/fps-assets'/f'{asset}.glb'
 bpy.context.preferences.filepaths.save_version=0; bpy.ops.wm.save_as_mainfile(filepath=str(blend)); bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',export_yup=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_apply=True)
 with glb.open('rb') as f: h=f.read(20); data=json.loads(f.read(struct.unpack_from('<I',h,12)[0]))
 nodes=[n.get('name','') for n in data['nodes']]; animations=[{'name':a['name'],'duration_seconds':max(data['accessors'][s['input']]['max'][0] for s in a['samplers']),'targets':sorted({nodes[c['target']['node']] for c in a['channels']})} for a in data['animations']]
 manifest.append({'id':kind,'asset_id':asset,'path':'/fps-assets/'+asset+'.glb','bytes':glb.stat().st_size,'nodes':nodes,'animations':animations,'throw_release_marker':.4 if kind!='bow' else None})
 for o in S.objects:
  if o.animation_data:
   for t in o.animation_data.nla_tracks: t.mute=t.name!=('Draw' if kind=='bow' else 'Throw')
 bpy.ops.object.camera_add(location=(.65,-1.5,.7)); cam=bpy.context.object; cam.rotation_euler=(Vector((0,.3,0))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.type='ORTHO'; cam.data.ortho_scale=1.15; S.camera=cam
 bpy.ops.object.light_add(type='AREA',location=(1,-1,2)); bpy.context.object.data.energy=450; bpy.context.object.data.size=3
 S.world.color=(.18,.18,.18); S.render.engine='CYCLES'; S.cycles.samples=16; S.render.resolution_x=480; S.render.resolution_y=480; S.render.resolution_percentage=100; S.render.image_settings.file_format='PNG'
 for frame in [0,15,24,39,60]:
  S.frame_set(frame); S.render.filepath=str(ROOT/'.audit'/f'fps-remodel-v2-{kind}-{frame}.png'); bpy.ops.render.render(write_still=True)
 for view,location in [('front',(0,-2,0)),('side',(2,0,0)),('perspective',(.45,-1.2,.35))]:
  cam.location=location; cam.rotation_euler=(Vector((0,.3,0))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.type='ORTHO' if view!='perspective' else 'PERSP'; cam.data.lens=35
  for frame in ([0,60] if kind=='bow' else [0]):
   S.frame_set(frame); S.render.filepath=str(ROOT/'.audit'/f'fps-remodel-finish-{kind}-{view}-{frame}.png'); bpy.ops.render.render(write_still=True)
(ROOT/'assets/fps/playful-v2-manifest.json').write_text(json.dumps({'weapons':manifest},indent=2),encoding='utf8')


