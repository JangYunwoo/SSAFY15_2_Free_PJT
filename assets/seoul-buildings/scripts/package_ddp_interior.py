"""Package validated DDP interior, source, four renders, browser proof and guide."""
import json,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];name='ddp_interior'
report=json.loads((ROOT/'reports/validation.json').read_text())
record=next(r for r in report['assets'] if r['file']==name+'.glb')
route=json.loads((ROOT/'reports/ddp-interior-navigation.json').read_text())
assert record['status']==route['status']=='PASS'
meta=json.loads((ROOT/f'exports/{name}.json').read_text())
qa=f'''# DDP 내부 검증

- GLB 재수입: PASS
- 삼각형: {record['triangles_after_import']:,}
- 메시: {record['meshes']}
- 재질: {record['materials']}
- GLB 크기: {record['bytes']:,} bytes
- 치수 (Blender XYZ): {meta['dimensions_blender_xyz_m']} m
- 면적 0 삼각형: {record['zero_area_triangles']}
- 외부 파일 의존성: 없음
- 지상 연결 경로 바닥 표본: {route['ground_floor_samples']}개 PASS
- 메자닌 바닥·머리 위 여유 표본: {route['mezzanine_floor_samples']}개 PASS
- 계단 디딤판 높이: {route['stair_treads_checked']}개 PASS
- 계단 상부 여유: 각 표본 2m 이상

로비, 전시홀, 계단 아트리움과 전체 단면 렌더를 시각 검토했다. 실시간 뷰어의 GLB 로드와 네 가지 시점 전환을 확인했다.

검사 범위는 내보낸 GLB의 실제 메시와 정적 레이캐스트다. 캐릭터 반경, 계단 컨트롤러, 엔진 콜라이더·내비메시 및 대상 기기의 성능은 별도 통합 검증이 필요하다.
'''
(ROOT/'docs/DDP_INTERIOR_QA.md').write_text(qa,encoding='utf-8')
files=[f'sources/{name}.blend',f'exports/{name}.glb',f'exports/{name}.json',f'exports/{name}.navigation.json']
files += [f'renders/{name}_{suffix}.png' for suffix in ('hero','overview','hall','atrium','viewer')]
files += ['docs/DDP_INTERIOR_README.md','docs/DDP_INTERIOR_QA.md','scripts/build_ddp_interior.py','scripts/build_assets.py','scripts/package_ddp_interior.py','reports/ddp-interior-navigation.json']
out=ROOT/'packages/ddp-interior-kit.zip'
out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for rel in files:
        assert (ROOT/rel).is_file(),rel
        z.write(ROOT/rel,rel)
    z.writestr('reports/interior-validation.json',json.dumps(record,indent=2))
with zipfile.ZipFile(out) as z:assert z.testzip() is None
print(json.dumps({'zip':str(out),'bytes':out.stat().st_size,'files':len(files)+1}))
