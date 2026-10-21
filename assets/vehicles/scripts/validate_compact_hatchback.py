"""Independent exported-GLB checks, executed in a fresh Blender process."""
import bpy
import json
import struct
import math
import hashlib
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
asset='compact_hatchback'
file=ROOT/'exports'/f'{asset}.glb'
data=file.read_bytes()
magic,version,length=struct.unpack_from('<4sII',data)
assert magic==b'glTF' and version==2 and length==len(data)
size,kind=struct.unpack_from('<II',data,12)
gltf=json.loads(data[20:20+size])
assert not gltf.get('animations') and not gltf.get('cameras')
assert all('uri' not in b for b in gltf.get('buffers',[]))
assert all('uri' not in i for i in gltf.get('images',[]))
manifest=json.loads((ROOT/'exports'/f'{asset}.json').read_text())
names={n.get('name') for n in gltf['nodes']}
materials={m['name'] for m in gltf['materials']}
assert len(manifest['wheels'])==4
assert all(v['node'] in names and v['material'] in materials for v in manifest['lights'].values())
assert not any(word in json.dumps(gltf).lower() for word in ['kia','picanto','morning','volvo','ikea'])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(file))
def descendants(o):
    return [n for n in o.children_recursive if n.type=='MESH']
checks=[]
for code,w in manifest['wheels'].items():
    wheel=bpy.data.objects[w['spin_node']]
    center=wheel.matrix_world.translation.copy()
    assert (center-Vector(w['center_blender'])).length<1e-5,(code,center)
    nodes=descendants(wheel)
    assert nodes
    coords=[wheel.matrix_world.inverted()@n.matrix_world@v.co for n in nodes for v in n.data.vertices]
    bbox_center=Vector([(max(p[i] for p in coords)+min(p[i] for p in coords))/2 for i in range(3)])
    assert bbox_center.length<.004,(code,bbox_center)
    old=wheel.rotation_euler.copy();wheel.rotation_euler.x+=1.1;bpy.context.view_layer.update()
    assert (wheel.matrix_world.translation-center).length<1e-6
    wheel.rotation_euler=old
    if w['steer_node']:
        steer=bpy.data.objects[w['steer_node']]
        assert wheel.parent==steer
        steer.rotation_euler.z+=.45;bpy.context.view_layer.update()
        assert (wheel.matrix_world.translation-center).length<1e-6
        steer.rotation_euler.z-=.45
    checks.append({'wheel':code,'pivot':list(center),'spin_keeps_hub_center':True,'steering_parent_verified':bool(w['steer_node'])})
tris=0
for o in bpy.context.scene.objects:
    if o.type!='MESH':continue
    assert max(abs(s-1) for s in o.scale)<1e-5
    assert all(math.isfinite(c) for v in o.data.vertices for c in v.co)
    o.data.calc_loop_triangles()
    assert all(t.area>1e-12 for t in o.data.loop_triangles),o.name
    tris+=len(o.data.loop_triangles)
assert tris==manifest['triangles'],(tris,manifest['triangles'])
bpy.context.view_layer.update()
for side in ('L','R'):
    light=bpy.data.objects['GEO_Light_Reverse_'+side]
    center=sum((light.matrix_world@Vector(c) for c in light.bound_box),Vector())/8
    hit,loc,normal,index,obj,matrix=bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(),center+Vector((0,2,0)),Vector((0,-1,0)))
    assert hit and obj==light,('reverse light occluded',side,obj.name if obj else None)
report={'status':'PASS','asset':asset,'sha256':hashlib.sha256(data).hexdigest(),'triangles':tris,'wheel_checks':checks,'independent_light_materials':len(manifest['lights']),
        'checks':['valid embedded GLB','four hub-centered wheel pivots','spin and steering keep hub centers','separate named light nodes and materials','reverse lenses visible from rear (raycast)','no brand or model wordmarks','finite nondegenerate triangles','unit object scale','no exported studio or animation clips']}
(ROOT/'reports'/'validation.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
