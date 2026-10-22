import bpy,json,struct,math
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
catalog=json.loads((ROOT/'exports/catalog.json').read_text(encoding='utf-8'))
expected_names={Path(v['glb']).stem for a in catalog['assets'] for v in a['variants'].values()}
assert len(catalog['assets'])==36 and len(expected_names)==66
assert {p.stem for p in (ROOT/'exports').glob('*.glb')}==expected_names
records=[]
for path in sorted((ROOT/'exports').glob('*.glb')):
    data=path.read_bytes();magic,version,size=struct.unpack_from('<III',data)
    assert magic==0x46546C67 and version==2 and size==len(data)
    length,kind=struct.unpack_from('<II',data,12);doc=json.loads(data[20:20+length])
    assert not doc.get('animations') and not doc.get('cameras')
    assert all('uri' not in b for b in doc.get('buffers',[]))
    assert all('uri' not in image for image in doc.get('images',[])), 'External image dependency'
    if not path.stem.startswith('ddp_'):assert not doc.get('images'), 'New builds must not redistribute photo textures'
    bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=str(path))
    meshes=[o for o in bpy.context.scene.objects if o.type=='MESH'];assert meshes
    assert all(math.isfinite(v) for o in meshes for p in o.data.vertices for v in p.co)
    tris=0;zero=0
    for o in meshes:
        o.data.calc_loop_triangles();tris+=len(o.data.loop_triangles)
        zero+=sum(t.area<1e-10 for t in o.data.loop_triangles)
    meta=json.loads(path.with_suffix('.json').read_text())
    assert tris==meta['triangles'];assert zero==0,(path.name,zero)
    assert (ROOT/'sources'/(path.stem+'.blend')).exists()
    assert (ROOT/'renders'/(path.stem+'.png')).exists()
    records.append({'asset':path.stem,'status':'PASS','triangles':tris,'meshes':len(meshes),'bytes':size,'zero_area_triangles':zero,'external_dependencies':0})
assert len(records)==66, len(records)
out={'status':'PASS','checks':['66 GLBs reimported into Blender','Finite mesh coordinates','Expected triangle counts','Zero-area triangle rejection','No external textures/buffers','Matching Blender sources and previews'], 'not_tested':['Runtime collision and navigation','Exact surveyed dimensions','Real-time light/shadow performance on target devices'], 'assets':records,'total_triangles':sum(r['triangles'] for r in records)}
(ROOT/'reports/validation.json').write_text(json.dumps(out,indent=2),encoding='utf-8')
print('VALIDATION_PASS',len(records),out['total_triangles'],flush=True)
