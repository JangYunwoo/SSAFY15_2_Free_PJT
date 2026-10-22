"""Assemble the review catalog, explicit replacement map and portable asset bundle."""
from pathlib import Path
import json,zipfile,shutil
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[1]
titles=['코엑스 · 별마당도서관','예술의전당','김포공항','서울식물원','성수 창고 카페','명동 쇼핑거리','성수 편집숍','중정 주택','서울숲','어린이대공원','중랑 장미공원','올림픽공원 평화의문']
ids=['coex','artscenter','gimpo','botanic','seongsu','myeongdong','boutique','myhome','seoulforest','childrenpark','rosepark','olympic']
categories=['현대 건축·대형 시설']*4+['상점·거리·주택']*4+['공원·야외 시설']*4
footprints=[(3.6,4.4),(3.4,2.6),(7,3.5),(3,2.4),(3,1.8),(2.6,1.6),(2.6,2.2),(2.6,2.2),(5,3.5),(4,3.5),(1.8,5),(6.5,5)]
exteriors=['둥근 유리 입면과 수평 전시관, 입구 캐노피를 가진 코엑스 동문 재해석.','넓은 처마와 원형 열주, 갓 모양의 지붕을 살린 공연 시설.','길게 펼쳐진 유리 청사와 들린 지붕, 차로와 승하차 캐노피.','오목한 접시 모양 지붕과 방사형 구조를 가진 식물원 온실.','붉은 벽돌과 박공지붕, 큰 철제 창을 갖춘 성수동 공장형 카페.','높이가 다른 상점군과 돌출 간판, 중앙 보행 거리를 조합한 블록.','큰 쇼윈도와 밝은 입면으로 구성한 2층 의류 편집숍.','세 동이 중정을 감싸는 주택과 목재 데크, 중앙 나무.','나무길과 연못, 목재 보행교, 휴식 벤치를 배치한 공원.','회전목마와 놀이시설, 출입구와 교차 산책로로 구성한 공원.','반복되는 아치와 장미 덩굴, 긴 꽃밭 산책로.','날개형 지붕과 높은 기둥, 열린 광장과 깃대를 갖춘 평화의문.']
interiors=['둥근 목재 서가 2개와 독서 테이블, 복층 갤러리와 접근 계단.','목재 무대와 붉은 객석, 매표 카운터가 있는 공연장·로비 축약 공간.','8개 체크인 카운터, 안내 표지와 대기 좌석, 대기줄 구획.','온실 골조 아래 연못과 식재 구역, 순환 보행로를 배치한 컷어웨이.','노출 철골 트러스와 긴 테이블, 커피 바와 실내 나무.','진열 선반과 화장품 매대, 계산대를 가진 소매점.','의류 행거와 접은 옷 진열대, 계산대와 피팅룸 커튼.','소파가 있는 거실과 주방·식탁, 유리 너머의 작은 중정.']+['야외 시설로, 별도 실내 모델이 없습니다.']*4
searches=json.loads((ROOT/'references/search-log.json').read_text(encoding='utf-8'))
catalog={'version':2,'style':'clean semi-realistic miniature','source_date':'2026-10-21','assets':[]}
for i,ident in enumerate(ids):
    meta_path=ROOT/'exports'/f'{ident}_exterior.json'
    meta=json.loads(meta_path.read_text()) if meta_path.exists() else None
    reference=next(s['url'] for s in searches if s['id']==ident)
    item={'id':ident,'title':titles[i],'category':categories[i],'interior':i<8,'reference':reference,'exteriorDescription':exteriors[i],'interiorDescription':interiors[i], 'legacy_half_extent_xz':footprints[i], 'runtime_replaced':False}
    if meta:
        w,d,h=meta['dimensions_blender_xyz_m'];item['recommended_uniform_scale']=round(min(2*footprints[i][0]/w,2*footprints[i][1]/d),5)
    item['variants']={v:{'glb':f'exports/{ident}_{v}.glb','blend':f'sources/{ident}_{v}.blend','preview':f'renders/{ident}_{v}.png'} for v in (['exterior','interior'] if i<8 else ['exterior'])}
    catalog['assets'].append(item)
(ROOT/'exports/catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2),encoding='utf-8')

import runpy
runpy.run_path(str(ROOT/'scripts/extend_catalog.py'))
runpy.run_path(str(ROOT/'scripts/finalize.py'))
