"""Build reference contour solids without rewriting any original GLB node or animation.

Run with Blender --background --python tools/fps/build_blueprint_assets.py -- --ids rifle.
Each assets/fps/dongle-ID-design-v1.json is the editable, rerunnable recipe and manifest.
"""
import argparse
import copy
import hashlib
import json
import math
import struct
import sys
from collections import defaultdict
from pathlib import Path

import bpy
import bmesh
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.geometry import intersect_ray_tri

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from blueprint_provenance import build_input_sha, expected_proof_paths

BASIS = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_glb(path):
    data = path.read_bytes()
    magic, version, length = struct.unpack_from('<III', data)
    assert magic == 0x46546C67 and version == 2 and length == len(data)
    chunks = {}
    offset = 12
    while offset < len(data):
        size, kind = struct.unpack_from('<II', data, offset)
        chunks[kind] = data[offset + 8:offset + 8 + size]
        offset += size + 8
    return json.loads(chunks[0x4E4F534A]), bytearray(chunks[0x004E4942])


def write_glb(path, document, binary):
    document['buffers'][0]['byteLength'] = len(binary)
    encoded = json.dumps(document, separators=(',', ':'), ensure_ascii=False).encode()
    encoded += b' ' * (-len(encoded) % 4)
    binary += b'\0' * (-len(binary) % 4)
    payload = struct.pack('<II', len(encoded), 0x4E4F534A) + encoded
    payload += struct.pack('<II', len(binary), 0x004E4942) + binary
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, len(payload) + 12) + payload)


def world_matrices(document):
    parents = {child: i for i, n in enumerate(document['nodes']) for child in n.get('children', [])}
    matrices = {}

    def resolve(i):
        if i in matrices:
            return matrices[i]
        n = document['nodes'][i]
        if 'matrix' in n:
            local = Matrix([n['matrix'][j:j + 4] for j in range(0, 16, 4)]).transposed()
        else:
            x, y, z, w = n.get('rotation', [0, 0, 0, 1])
            local = Matrix.LocRotScale(Vector(n.get('translation', [0, 0, 0])), Quaternion((w, x, y, z)), Vector(n.get('scale', [1, 1, 1])))
        matrices[i] = resolve(parents[i]) @ local if i in parents else local
        return matrices[i]

    return {i: resolve(i) for i in range(len(document['nodes']))}


def reset_import_pose(document):
    matrices = world_matrices(document)
    parents = {child: i for i, n in enumerate(document['nodes']) for child in n.get('children', [])}
    for obj in bpy.context.scene.objects:
        if obj.animation_data:
            obj.animation_data.action = None
            for track in obj.animation_data.nla_tracks:
                track.mute = True
    for i, node in enumerate(document['nodes']):
        obj = bpy.data.objects.get(node['name'])
        if obj is None:
            raise ValueError(f'import lost original node {node["name"]}')
        local = matrices[parents[i]].inverted() @ matrices[i] if i in parents else matrices[i]
        obj.matrix_basis = BASIS @ local @ BASIS.inverted()
    bpy.context.view_layer.update()


def pixel_point(design, point, x=0):
    r = design['registration']
    px, py = point
    vertical_scale = r.get('lowerUnitsPerPixel', r['unitsPerPixel'][1]) if py > r['originPx'][1] else r['unitsPerPixel'][1]
    return reference_axes(design, (x, r['yAtOrigin'] + (r['originPx'][1] - py) * vertical_scale, r['zAtOrigin'] + (px - r['originPx'][0]) * r['unitsPerPixel'][0]))


def reference_axes(design, values):
    result = [0., 0., 0.]
    for target, value in zip(design['registration'].get('planeAxes', [0, 1, 2]), values):
        result[target] = value
    return Vector(result)


def reference_frame(design, document):
    name = design['registration'].get('frameNode')
    if name is None:
        return Matrix.Identity(4)
    index = next(i for i, node in enumerate(document['nodes']) if node['name'] == name)
    return world_matrices(document)[index]


def part_frame(design, part):
    angles = part.get('rotationDegrees')
    if angles is None:
        return Matrix.Identity(4)
    point = part['rotationPivot'] if 'rotationPivot' in part else part['center']
    pivot = pixel_point(design, point, part.get('x', 0))
    rotation = Euler(tuple(math.radians(value) for value in angles), 'XYZ').to_matrix().to_4x4()
    return Matrix.Translation(pivot) @ rotation @ Matrix.Translation(-pivot)


def make_mesh(name, vertices, faces, material, bevel=0):
    mesh = bpy.data.meshes.new('GEO-' + name)
    mesh.from_pydata([BASIS @ Vector(v) for v in vertices], [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new('GEO-' + name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(material)
    if bevel:
        modifier = obj.modifiers.new('Rounded reference edges', 'BEVEL')
        modifier.width = bevel
        modifier.segments = 3
    return obj


def contour(design, name, part, material):
    outline = part['points']
    depth = part['depth']
    center = part.get('x', 0)
    profile = part.get('depthProfile', [[0, .86], [.14, 1], [.86, 1], [1, .86]])
    centroid = [sum(p[i] for p in outline) / len(outline) for i in range(2)]
    vertices = []
    for along, factor in profile:
        for point in outline:
            fitted = [centroid[i] + (point[i] - centroid[i]) * factor for i in range(2)]
            vertices.append(pixel_point(design, fitted, center + depth * (along - .5)))
    count = len(outline)
    faces = [tuple(reversed(range(count))), tuple((len(profile) - 1) * count + i for i in range(count))]
    for ring in range(len(profile) - 1):
        for i in range(count):
            j = (i + 1) % count
            faces.append((ring * count + i, ring * count + j, (ring + 1) * count + j, (ring + 1) * count + i))
    return make_mesh(name, vertices, faces, material, part.get('bevel', .002))


def tube(design, name, part, material):
    points = [pixel_point(design, p, part.get('x', 0)) for p in part['points']]
    radii = part.get('radii', [part.get('radius', 0)] * len(points))
    if len(points) < 2 or len(radii) != len(points) or any(not math.isfinite(r) or r <= 0 for r in radii):
        raise ValueError('tube requires a positive radius for every path station')
    count = part.get('segments', 12)
    vertices = []
    for i, point in enumerate(points):
        radius = radii[i]
        tangent = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        across = reference_axes(design, (1, 0, 0))
        up = tangent.cross(across).normalized()
        for j in range(count):
            theta = math.tau * j / count
            vertices.append(point + radius * (across * math.cos(theta) + up * math.sin(theta)))
    faces = [tuple(reversed(range(count))), tuple((len(points) - 1) * count + i for i in range(count))]
    for i in range(len(points) - 1):
        for j in range(count):
            k = (j + 1) % count
            faces.append((i * count + j, i * count + k, (i + 1) * count + k, (i + 1) * count + j))
    return make_mesh(name, vertices, faces, material)


def ellipsoid(design, name, part, material):
    location = pixel_point(design, part['center'], part.get('x', 0))
    sx, sy = design['registration']['unitsPerPixel']
    count, rings = 32, 16
    vertices = [location + reference_axes(design, (0, -part['radii'][1] * sy, 0))]
    for j in range(1, rings):
        latitude = -math.pi / 2 + math.pi * j / rings
        for i in range(count):
            angle = math.tau * i / count
            vertices.append(location + reference_axes(design, (math.cos(latitude) * math.cos(angle) * part['depth'] / 2, math.sin(latitude) * part['radii'][1] * sy, math.cos(latitude) * math.sin(angle) * part['radii'][0] * sx)))
    vertices.append(location + reference_axes(design, (0, part['radii'][1] * sy, 0)))
    faces = []
    for i in range(count):
        j = (i + 1) % count
        faces += [(0, 1 + j, 1 + i), (len(vertices) - 1, 1 + (rings - 2) * count + i, 1 + (rings - 2) * count + j)]
    for ring_index in range(rings - 2):
        for i in range(count):
            j = (i + 1) % count
            base = 1 + ring_index * count
            faces.append((base + i, base + j, base + count + j, base + count + i))
    obj = make_mesh(name, vertices, faces, material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def ring(design, name, part, material):
    center = pixel_point(design, part['center'], part.get('x', 0))
    sx, sy = design['registration']['unitsPerPixel']
    radial = part['radii']
    inner = part['innerRadii']
    segments = part.get('segments', 64)
    vertices = []
    for x in [-part['depth'] / 2, part['depth'] / 2]:
        for radii in [radial, inner]:
            for i in range(segments):
                t = math.tau * i / segments
                vertices.append(center + reference_axes(design, (x, math.sin(t) * radii[1] * sy, math.cos(t) * radii[0] * sx)))
    faces = []
    for i in range(segments):
        j = (i + 1) % segments
        faces += [(i, j, 2 * segments + j, 2 * segments + i), (segments + j, segments + i, 3 * segments + i, 3 * segments + j), (i, segments + i, segments + j, j), (2 * segments + j, 3 * segments + j, 3 * segments + i, 2 * segments + i)]
    return make_mesh(name, vertices, faces, material, part.get('bevel', .002))


BUILDERS = {'contour': contour, 'tube': tube, 'ellipsoid': ellipsoid, 'ring': ring}


def material_from_recipe(name, recipe):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*recipe['color'], 1)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*recipe['color'], 1)
    bsdf.inputs['Metallic'].default_value = recipe.get('metallic', 0)
    bsdf.inputs['Roughness'].default_value = recipe.get('roughness', .4)
    if recipe.get('emission'):
        bsdf.inputs['Emission Color'].default_value = (*recipe['emission'], 1)
        bsdf.inputs['Emission Strength'].default_value = 1
    return material


def add_accessor(document, binary, values, components, kind, target):
    flat = [v for item in values for v in item] if components > 1 else values
    binary += b'\0' * (-len(binary) % 4)
    offset = len(binary)
    data = struct.pack('<' + ('f' if kind == 5126 else 'I') * len(flat), *flat)
    binary.extend(data)
    view = len(document['bufferViews'])
    document['bufferViews'].append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(data), 'target': target})
    accessor = {'bufferView': view, 'componentType': kind, 'count': len(values), 'type': {1: 'SCALAR', 3: 'VEC3'}[components]}
    if components == 3:
        accessor['min'] = [min(v[i] for v in values) for i in range(3)]
        accessor['max'] = [max(v[i] for v in values) for i in range(3)]
    index = len(document['accessors'])
    document['accessors'].append(accessor)
    return index


def mesh_payload(obj, matrix, material_index, document, binary):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    mesh.calc_loop_triangles()
    transform = matrix.inverted() @ BASIS.inverted() @ obj.matrix_world
    normal_transform = transform.to_3x3().inverted().transposed()
    positions, normals, indices = [], [], []
    for triangle in mesh.loop_triangles:
        for vertex_index in triangle.vertices:
            positions.append(tuple(transform @ mesh.vertices[vertex_index].co))
            normal = mesh.vertices[vertex_index].normal if mesh.polygons[triangle.polygon_index].use_smooth else triangle.normal
            normals.append(tuple((normal_transform @ normal).normalized()))
            indices.append(len(indices))
    if not positions:
        raise ValueError(f'empty generated mesh {obj.name}')
    primitive = {'attributes': {'POSITION': add_accessor(document, binary, positions, 3, 5126, 34962), 'NORMAL': add_accessor(document, binary, normals, 3, 5126, 34962)}, 'indices': add_accessor(document, binary, indices, 1, 5125, 34963), 'material': material_index}
    evaluated.to_mesh_clear()
    return primitive, len(indices) // 3


def merge_into_imported(target, parts):
    inverse = target.matrix_world.inverted()
    vertices, faces, material_indices, materials = [], [], [], []
    for obj in parts:
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        offset = len(vertices)
        transform = inverse @ obj.matrix_world
        vertices.extend([transform @ v.co for v in mesh.vertices])
        faces.extend([tuple(offset + i for i in poly.vertices) for poly in mesh.polygons])
        material_indices.extend([len(materials)] * len(mesh.polygons))
        materials.append(obj.data.materials[0])
        evaluated.to_mesh_clear()
    mesh = bpy.data.meshes.new(target.name + ' reference solids')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    for material in materials:
        mesh.materials.append(material)
    for poly, material_index in zip(mesh.polygons, material_indices):
        poly.material_index = material_index
    target.data = mesh


def visible_bounds(objects):
    points = []
    for obj in objects:
        if obj.type != 'MESH':
            continue
        used = {i for p in obj.data.polygons if p.area > 1e-12 for i in p.vertices}
        points.extend(BASIS.inverted() @ obj.matrix_world @ obj.data.vertices[i].co for i in used)
    lo = [min(p[i] for p in points) for i in range(3)]
    hi = [max(p[i] for p in points) for i in range(3)]
    return {'min': lo, 'max': hi, 'dimensions': [hi[i] - lo[i] for i in range(3)]}


def sight_intersections(document, ignored):
    matrices = world_matrices(document)
    named = {n['name']: i for i, n in enumerate(document['nodes'])}
    rear = matrices[named['sight_rear']].translation
    front = matrices[named['sight_front']].translation
    rear = rear - (front - rear).normalized() * .5
    ray = front - rear
    found = set()
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH' or obj.name in ignored:
            continue
        obj.data.calc_loop_triangles()
        transform = BASIS.inverted() @ obj.matrix_world
        for triangle in obj.data.loop_triangles:
            vertices = [transform @ obj.data.vertices[i].co for i in triangle.vertices]
            hit = intersect_ray_tri(*vertices, ray.normalized(), rear, True)
            if hit is not None and 1e-5 < (hit - rear).length < ray.length - 1e-5:
                found.add(obj.name)
                break
    return sorted(found)


def accessor_values(document, binary, index):
    accessor = document['accessors'][index]
    view = document['bufferViews'][accessor['bufferView']]
    size = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[accessor['type']]
    assert accessor['componentType'] == 5126
    start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    stride = view.get('byteStride', size * 4)
    return [struct.unpack_from('<' + 'f' * size, binary, start + i * stride) for i in range(accessor['count'])]


def sample_original_clip(document, binary, name, fraction):
    reset_import_pose(document)
    clip = next(a for a in document['animations'] if a['name'] == name)
    duration = max(accessor_values(document, binary, s['input'])[-1][0] for s in clip['samplers'])
    time = duration * fraction
    for channel in clip['channels']:
        sampler = clip['samplers'][channel['sampler']]
        times = accessor_values(document, binary, sampler['input'])
        values = accessor_values(document, binary, sampler['output'])
        lower = max(i for i, sample in enumerate(times) if sample[0] <= time + 1e-7)
        upper = min(lower + 1, len(times) - 1)
        blend = 0 if lower == upper else min(1, max(0, (time - times[lower][0]) / (times[upper][0] - times[lower][0])))
        if sampler.get('interpolation') == 'STEP':
            blend = 0
        elif sampler.get('interpolation', 'LINEAR') != 'LINEAR':
            raise ValueError('proof sampling supports original LINEAR and STEP channels only')
        obj = bpy.data.objects[document['nodes'][channel['target']['node']]['name']]
        path = channel['target']['path']
        if path == 'rotation':
            a, b = values[lower], values[upper]
            rotation = Quaternion((a[3], *a[:3])).slerp(Quaternion((b[3], *b[:3])), blend)
            converted = (BASIS.to_3x3() @ rotation.to_matrix() @ BASIS.to_3x3().inverted()).to_quaternion()
            obj.rotation_mode = 'QUATERNION'
            obj.rotation_quaternion = converted
        else:
            value = Vector(values[lower]).lerp(Vector(values[upper]), blend)
            if path == 'translation':
                obj.location = BASIS.to_3x3() @ value
            elif path == 'scale':
                obj.scale = (value.x, value.z, value.y)
    bpy.context.view_layer.update()
    return duration * fraction


def render_views(design, objects, document, binary):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 900
    scene.render.resolution_y = 600
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.film_transparent = True
    if scene.world is None:
        scene.world = bpy.data.worlds.new('Proof world')
    scene.world.color = (.28, .28, .28)
    scene.view_settings.view_transform = 'Standard'
    corners = [o.matrix_world @ Vector(c) for o in objects for c in o.bound_box if o.type == 'MESH']
    minimum = Vector([min(v[i] for v in corners) for i in range(3)])
    maximum = Vector([max(v[i] for v in corners) for i in range(3)])
    center = (minimum + maximum) / 2
    size = maximum - minimum
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    camera.name = 'Proof camera'
    scene.camera = camera
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = max(size) * 1.18
    for location, energy, area in [((2, -1, 3), 160, 3), ((-2, -1, 1), 90, 2), ((0, 3, 2), 140, 2)]:
        bpy.ops.object.light_add(type='AREA', location=center + Vector(location))
        light = bpy.context.object
        light.name = 'Proof light'
        light.data.energy = energy
        light.data.shape = 'DISK'
        light.data.size = area
        light.rotation_euler = (center - light.location).to_track_quat('-Z', 'Y').to_euler()
    paths = {}
    design['renderCameras'] = {}
    frame = reference_frame(design, document)
    axes = Matrix([reference_axes(design, values) for values in [(1, 0, 0), (0, 1, 0), (0, 0, 1)]]).transposed().to_4x4()
    camera_basis = (BASIS @ frame @ axes @ BASIS.inverted()).to_3x3()
    for view, delta in [('side', (-3, 0, 0)), ('reverse', (3, 0, 0)), ('top', (0, 0, 3)), ('underside', (0, 0, -3)), ('front', (0, 3, 0)), ('three-quarter', (-2.2, 2.4, 1.3))]:
        direction = Vector(delta)
        direction.x *= -design['registration'].get('primaryDepthSide', -1)
        camera.location = center + camera_basis @ direction
        camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()
        camera.data.ortho_scale = max(size) * 1.18
        bpy.context.view_layer.update()
        projected_bounds = [world_to_camera_view(scene, camera, corner) for corner in corners]
        camera.data.ortho_scale *= max((max(p.x for p in projected_bounds) - min(p.x for p in projected_bounds)) / .87, (max(p.y for p in projected_bounds) - min(p.y for p in projected_bounds)) / .82)
        projected = []
        for point in [(0, 0), (1, 0), (0, 1)]:
            ndc = world_to_camera_view(scene, camera, BASIS @ frame @ pixel_point(design, point))
            projected.append([ndc.x * scene.render.resolution_x, (1 - ndc.y) * scene.render.resolution_y])
        design['renderCameras'][view] = {'orthographicScale': camera.data.ortho_scale, 'pixelProjectionBasis': projected, 'resolution': [scene.render.resolution_x, scene.render.resolution_y]}
        scene.render.filepath = str(ROOT / '.audit' / f'fps-blueprint-pilot-{design["id"]}-{view}.png')
        bpy.ops.render.render(write_still=True)
        paths[view] = str(Path(scene.render.filepath).relative_to(ROOT)).replace('\\', '/')
        if view == 'side':
            for name in design.get('retainedNodes', []):
                bpy.data.objects[name].hide_render = True
            scene.render.filepath = str(ROOT / '.audit' / f'fps-blueprint-pilot-{design["id"]}-cosmetic-side.png')
            bpy.ops.render.render(write_still=True)
            paths['cosmetic-side'] = str(Path(scene.render.filepath).relative_to(ROOT)).replace('\\', '/')
            for name in design.get('retainedNodes', []):
                bpy.data.objects[name].hide_render = False
    available_clips = {clip['name'] for clip in document['animations']}
    clip_name = next(name for name in ['Draw', 'Reload', 'Attack', 'Throw'] if name in available_clips)
    for fraction in [.5, 1.]:
        sample_original_clip(document, binary, clip_name, fraction)
        scene.render.filepath = str(ROOT / '.audit' / f'fps-blueprint-pilot-{design["id"]}-{clip_name.lower()}-{fraction:.1f}.png')
        bpy.ops.render.render(write_still=True)
        paths[f'{clip_name}-{fraction}'] = str(Path(scene.render.filepath).relative_to(ROOT)).replace('\\', '/')
    reset_import_pose(document)
    return paths


def build(identifier, render, verify_existing=False):
    inventory = json.loads((ROOT / 'assets/fps/blueprint-inventory.json').read_text())
    record = next(r for r in inventory['records'] if r['id'] == identifier)
    path = ROOT / f'assets/fps/dongle-{identifier}-design-v1.json'
    design = json.loads(path.read_text(encoding='utf-8'))
    assert design['sourceGlb'] == record['path'], 'source must come from frozen inventory'
    assert digest(ROOT / record['path']) == record['sha256'], 'original changed'
    assert digest(ROOT / design['reference']) == design['referenceSha'], 'reference changed'
    assert design['id'] == identifier
    assert design['glb'] == f'frontend/public/fps-assets/dongle-{identifier}-design-v1.glb'
    assert design['blend'] == f'assets/fps/dongle-{identifier}-design-v1.blend'
    input_sha = build_input_sha(design, record['sha256'])
    document, binary = read_glb(ROOT / record['path'])
    original = copy.deepcopy(document)
    original_binary = bytes(binary)
    matrices = world_matrices(document)
    frame = reference_frame(design, document)
    node_by_name = {n['name']: i for i, n in enumerate(document['nodes'])}
    parents = {child: i for i, n in enumerate(document['nodes']) for child in n.get('children', [])}
    animated = {c['target']['node'] for a in document.get('animations', []) for c in a['channels']}
    ancestry = {}
    for i, node in enumerate(document['nodes']):
        chain = [i]
        while chain[-1] in parents:
            chain.append(parents[chain[-1]])
        ancestry[node['name']] = chain
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / record['path']))
    original_actions = tuple(action.name for action in bpy.data.actions)
    bpy.context.scene.frame_set(0)
    reset_import_pose(document)
    source_objects = {n['name']: bpy.data.objects.get(n['name']) for n in document['nodes']}
    source_bounds = visible_bounds(source_objects.values())
    new_materials, material_indices = {}, {}
    for key, recipe in design['materials'].items():
        new_materials[key] = material_from_recipe(identifier + ' ' + key, recipe)
        material_indices[key] = len(document.setdefault('materials', []))
        material = {'name': identifier + ' ' + key, 'pbrMetallicRoughness': {'baseColorFactor': [*recipe['color'], 1], 'metallicFactor': recipe.get('metallic', 0), 'roughnessFactor': recipe.get('roughness', .4)}}
        if recipe.get('emission'):
            material['emissiveFactor'] = recipe['emission']
        document['materials'].append(material)
    by_owner = defaultdict(list)
    generated = []
    metrics = []
    for name, part in design['partrecipes'].items():
        owner = part['owner']
        index = node_by_name[owner]
        assert 'mesh' in document['nodes'][index], f'{owner} is not an original mesh slot'
        obj = BUILDERS[part['kind']](design, name, part, new_materials[part['material']])
        obj.matrix_world = BASIS @ frame @ part_frame(design, part) @ BASIS.inverted()
        bpy.context.view_layer.update()
        by_owner[owner].append((obj, part['material']))
        generated.append(obj)
        part['originalNodeIndex'] = index
        part['originalMeshSlot'] = document['nodes'][index]['mesh']
        part['localFrame'] = 'frozen original node, inverse world transform applied to geometry only'
        part['visibilityOwner'] = part.get('visibilityOwner', 'weapon')
        part['animationOwner'] = part.get('animationOwner', 'weapon')
        part['motionOwners'] = [document['nodes'][i]['name'] for i in ancestry[owner] if i in animated]
        assert part['animationOwner'] in [document['nodes'][i]['name'] for i in ancestry[owner]], f'wrong animation ownership for {name}'
        bm = bmesh.new()
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        bm.from_mesh(mesh)
        boundary = sum(1 for edge in bm.edges if not edge.is_manifold)
        volume = abs(bm.calc_volume())
        metrics.append({'part': name, 'closed': boundary == 0, 'nonManifoldEdges': boundary, 'volume': volume})
        if boundary or volume <= 1e-12:
            raise ValueError(f'{name} must be a closed nonzero solid')
        bm.free()
        evaluated.to_mesh_clear()
    triangles = 0
    retained = set(design.get('retainedNodes', []))
    retired = []
    for index, node in enumerate(document['nodes']):
        if 'mesh' not in node or node['name'] in retained:
            continue
        owner = node['name']
        parts = by_owner.get(owner, [])
        if not parts:
            protected = {'magazine', 'bolt', 'feed_cover', 'speedloader', 'pouch_root', 'pouch_flap', 'bow_limb_upper', 'bow_limb_lower', 'arrow_visual', 'bowstring_top', 'bowstring_bottom'}
            protected.update(f'switch_segment_{i}' for i in range(5))
            assert not any(document['nodes'][i]['name'] in protected for i in ancestry[owner]), f'moving or visibility-sensitive part {owner} requires new geometry or explicit retention'
            retired.append(owner)
            position = add_accessor(document, binary, [(0., 0., 0.)] * 3, 3, 5126, 34962)
            normal = add_accessor(document, binary, [(0., 1., 0.)] * 3, 3, 5126, 34962)
            indices = add_accessor(document, binary, [0, 1, 2], 1, 5125, 34963)
            document['meshes'][node['mesh']]['primitives'] = [{'attributes': {'POSITION': position, 'NORMAL': normal}, 'indices': indices, 'material': next(iter(material_indices.values()))}]
            source_objects[owner].data = bpy.data.meshes.new(owner + ' retired cosmetic')
            continue
        primitives = []
        for obj, key in parts:
            primitive, count = mesh_payload(obj, matrices[index], material_indices[key], document, binary)
            primitives.append(primitive)
            triangles += count
        document['meshes'][node['mesh']]['primitives'] = primitives
        merge_into_imported(source_objects[owner], [obj for obj, _ in parts])
    assert document['nodes'] == original['nodes']
    assert document.get('animations') == original.get('animations')
    assert bytes(binary[:len(original_binary)]) == original_binary
    assert document['accessors'][:len(original['accessors'])] == original['accessors']
    assert document['bufferViews'][:len(original['bufferViews'])] == original['bufferViews']
    assert document.get('scene') == original.get('scene')
    assert document.get('scenes') == original.get('scenes')
    for obj in generated:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.context.view_layer.update()
    output_bounds = visible_bounds(source_objects.values())
    sight_occluders = sight_intersections(document, set(design.get('retainedNodes', [])))
    output = ROOT / design['glb']
    proof = {}
    if verify_existing:
        scratch = ROOT / '.audit' / f'fps-blueprint-verify-{identifier}.glb'
        write_glb(scratch, document, binary)
        assert scratch.read_bytes() == output.read_bytes(), f'{identifier}: regenerated GLB differs; existing artifacts were not changed ({scratch})'
        prior = design['buildReport']
        assert prior['outputSha'] == digest(output), f'{identifier}: existing output hash changed'
        proof = prior['renderProof']
        assert proof == expected_proof_paths(identifier, [clip['name'] for clip in document['animations']]), f'{identifier}: existing proof paths changed'
        assert design.get('renderCameras'), f'{identifier}: existing camera evidence missing'
        for proof_path in proof.values():
            assert (ROOT / proof_path).is_file(), f'{identifier}: existing proof missing {proof_path}'
        if prior.get('provenance'):
            provenance = prior['provenance']
            assert provenance['outputSha'] == digest(output), f'{identifier}: existing provenance output changed'
            assert provenance['blend'] == {'path': design['blend'], 'sha256': digest(ROOT / design['blend'])}, f'{identifier}: existing blend changed; cannot attest it'
            assert provenance['renderProof'] == {view: {'path': proof_path, 'sha256': digest(ROOT / proof_path)} for view, proof_path in proof.items()}, f'{identifier}: existing proof bytes changed; rerender required'
    else:
        write_glb(output, document, binary)
    bpy.context.preferences.filepaths.save_version = 0
    assert tuple(action.name for action in bpy.data.actions) == original_actions, 'original imported actions changed'
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / design['blend']))
    if render:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(output))
        bpy.context.scene.frame_set(0)
        reset_import_pose(document)
        proof = render_views(design, [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.vertices)], document, binary)
    report = {'id': identifier, 'sourceSha': record['sha256'], 'outputSha': digest(output), 'bytes': output.stat().st_size, 'originalBytesRetained': len(original_binary), 'newTriangles': triangles, 'generatedSolidCount': len(metrics), 'partTopology': metrics, 'retiredCosmeticNodes': retired, 'retainedNodes': sorted(retained), 'renderProof': proof, 'nodeJsonExact': True, 'originalAccessorsExact': True, 'originalBinaryPrefixExact': True, 'sourceVisibleBounds': source_bounds, 'outputVisibleBounds': output_bounds, 'dimensionRatios': [output_bounds['dimensions'][i] / source_bounds['dimensions'][i] for i in range(3)], 'centralSightRayOccluders': sight_occluders}
    assert input_sha == build_input_sha(design, record['sha256']), 'builder changed authoring inputs'
    report['provenance'] = {
        'schema': 1, 'mode': 'verified-existing' if verify_existing else 'rendered' if render else 'unrendered',
        'buildInputSha': input_sha, 'builderSha': digest(Path(__file__)),
        'canonicalizerSha': digest(Path(__file__).with_name('blueprint_provenance.py')),
        'sourceSha': record['sha256'], 'outputSha': report['outputSha'],
        'blend': {'path': design['blend'], 'sha256': digest(ROOT / design['blend'])},
        'renderProof': {view: {'path': proof_path, 'sha256': digest(ROOT / proof_path)} for view, proof_path in proof.items()},
    }
    design['buildReport'] = report
    design['retiredNodes'] = [{'node': name, 'reason': 'original cosmetic surface replaced by the declared reference solids; zero-area triangle preserves the original mesh binding', 'replacementOwnedParts': [key for key, part in design['partrecipes'].items() if part['animationOwner'] == 'weapon']} for name in retired]
    path.write_text(json.dumps(design, indent=2) + '\n', encoding='utf-8')
    (ROOT / '.audit' / f'fps-blueprint-pilot-{identifier}-report.json').write_text(json.dumps(report, indent=2) + '\n')
    print('BLUEPRINT_RESULT ' + json.dumps({key: report[key] for key in ['id', 'outputSha', 'bytes', 'newTriangles', 'generatedSolidCount', 'centralSightRayOccluders']}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--ids', required=True)
    parser.add_argument('--render', action='store_true')
    parser.add_argument('--verify-existing', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if args.render and args.verify_existing:
        parser.error('--render and --verify-existing are mutually exclusive')
    identifiers = [record['id'] for record in json.loads((ROOT / 'assets/fps/blueprint-inventory.json').read_text())['records']] if args.ids == 'all' else args.ids.split(',')
    for identifier in identifiers:
        build(identifier, args.render, args.verify_existing)
