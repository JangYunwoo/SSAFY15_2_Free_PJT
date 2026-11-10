import bpy, json, math, struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
def p(v): return (v[0], -v[2], v[1])
def empty(name, parent, pos=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = p(pos)
    return obj
def material(name, color):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bsdf = next(node for node in m.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = .88
    return m
def box(name, parent, pos, size, mat):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = p(pos)
    obj.dimensions = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bevel = obj.modifiers.new('soft cloth edges', 'BEVEL')
    bevel.width = .012
    bevel.segments = 3
    obj.modifiers.new('weighted normals', 'WEIGHTED_NORMAL')
    return obj
def clip(obj, keys):
    for frame, loc, rot in keys:
        obj.location = p(loc)
        obj.rotation_euler = (rot[0], -rot[2], rot[1])
        obj.keyframe_insert('location', frame=frame)
        obj.keyframe_insert('rotation_euler', frame=frame)
    action = obj.animation_data.action
    action.name = obj.name + '_Reload_v3'
    track = obj.animation_data.nla_tracks.new()
    track.name = 'Reload'
    strip = track.strips.new('Reload', 0, action)
    strip.action_frame_start = 0
    strip.action_frame_end = 60
    strip.frame_end = 60
    obj.animation_data.action = None

manifest = []
for kind in ('ricochet_disc', 'lob_bomb'):
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'assets/fps' / f'dongle-{kind}-v2.blend'))
    scene = bpy.context.scene
    scene.render.fps = 60
    equip = bpy.data.objects['equip_pivot']
    reload = bpy.data.objects['reload_pivot']
    for track in list(reload.animation_data.nla_tracks):
        if track.name == 'Reload': reload.animation_data.nla_tracks.remove(track)
    cloth = material('pouch canvas', (.29, .17, .085))
    edge = material('pouch binding', (.47, .29, .13))
    shadow = material('pouch dark mouth', (.025, .016, .009))
    pouch = empty('pouch_root', equip)
    mouth = empty('pouch_mouth', pouch, (0, 0, 0))
    width, depth = {'ricochet_disc': (.40, .40), 'lob_bomb': (.31, .30)}[kind]
    rim = .025
    hinge = -depth / 2
    box('pouch body', pouch, (0, -.095, 0), (width, .20, depth), cloth)
    box('pouch mouth interior', pouch, (0, .008, 0), (width - 2 * rim, .012, depth - 2 * rim), shadow)
    for x in (-width / 2 + rim / 2, width / 2 - rim / 2): box('pouch rim side', pouch, (x, .012, 0), (rim, rim, depth), edge)
    for z in (-depth / 2 + rim / 2, depth / 2 - rim / 2): box('pouch rim', pouch, (0, .012, z), (width - 2 * rim, rim, rim), edge)
    flap = empty('pouch_flap', pouch, (0, .025, hinge))
    box('pouch flap cloth', flap, (0, .006, depth / 2), (width, .025, depth), cloth)
    z = (0, 0, 0)
    clip(reload, [(0,z,z),(18,(.12,-.35,0),z),(34.8,(.12,-.35,0),z),(51.6,(.015,-.025,0),z),(60,z,z)])
    clip(pouch, [(0,(.12,-.78,-.30),z),(7.2,(.12,-.78,-.30),z),(18,(.12,-.35,-.30),z),(34.8,(.12,-.35,-.30),z),(48,(.12,-.35,-.30),z),(55.2,(.12,-.78,-.30),z),(60,(.12,-.78,-.30),z)])
    clip(flap, [(0,(0,.025,hinge),z),(7.2,(0,.025,hinge),z),(18,(0,.025,hinge),(-1.35,0,0)),(34.8,(0,.025,hinge),(-1.35,0,0)),(48,(0,.025,hinge),z),(60,(0,.025,hinge),z)])
    scene.frame_set(0)
    bpy.context.view_layer.update()
    asset = f'dongle-{kind}-v3'
    blend = ROOT / 'assets/fps' / f'{asset}.blend'
    glb = ROOT / 'frontend/public/fps-assets' / f'{asset}.glb'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format='GLB', export_yup=True, export_animations=True, export_animation_mode='NLA_TRACKS', export_apply=True)
    with glb.open('rb') as f:
        header = f.read(20)
        data = json.loads(f.read(struct.unpack_from('<I', header, 12)[0]))
    nodes = [n.get('name', '') for n in data['nodes']]
    animations = [{'name': a['name'], 'duration_seconds': max(data['accessors'][s['input']]['max'][0] for s in a['samplers']), 'targets': sorted({nodes[c['target']['node']] for c in a['channels']})} for a in data['animations']]
    manifest.append({'id': kind, 'asset_id': asset, 'path': '/fps-assets/' + asset + '.glb', 'bytes': glb.stat().st_size, 'nodes': nodes, 'animations': animations, 'throw_release_marker': .4})
(ROOT / 'assets/fps/pocket-v3-manifest.json').write_text(json.dumps({'weapons': manifest}, indent=2), encoding='utf8')
