"""Catalog for every requested inventory category, plus the extra Peace Gate."""
import json,re,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
modern=[('ddp','동대문디자인플라자','연속된 비대칭 은색 곡면과 잔디 지붕, 곡선 진입로.','로비·전시홀·조형 계단으로 연결된 내부. 이전 사진 기반 리뉴얼 원본을 재검토하여 수록.'),('namsan','남산서울타워','가느다란 흰 샤프트와 원형 전망 포드, 빨간색·흰색 안테나.','반원형 파노라마 창, 관람 망원경과 승강기 코어.'),('museum','국립중앙박물관','긴 석재 전시동과 가운데 열린 통과 공간, 앞마당 반사 연못.','중앙 석탑을 가진 긴 복층 전시 통로와 유물 진열.'),('worldcup','서울월드컵경기장','기둥과 케이블이 받치는 개방형 막 지붕, 내부 축구장.','지붕을 제거한 관중석·축구 필드 컷어웨이.'),('mokdong','목동 주거 단지','높이가 다른 밝은 아파트 3동, 반복 창과 단지 산책로.','넓은 창, 거실 소파와 주방·식탁을 갖춘 주거 공간.'),('gocheok','고척스카이돔','타원형 폐쇄 돔과 둘레 기둥, 입구 표지.','돔을 제거한 야구 필드와 계단형 관중석.'),('gasan','G밸리 가산디지털단지','유리 커튼월 업무 타워 2동과 저층 포디움.','안내 데스크·대기 좌석·기둥으로 구성한 업무 로비.'),('assembly','국회의사당','청록색 돔, 전면 열주와 넓은 계단.','반원형 좌석과 의장석을 갖춘 회의 공간.'),('b63','63빌딩','금색 반사 입면과 촘촘한 수평 띠의 직사각 타워.','유리 파노라마 창과 관람 망원경, 갤러리 패널.'),('gangnamstn','강남역','아치 캐노피, 계단 입구와 출구 표지.','스크린도어·개찰구·기둥과 점자 유도선.'),('ballpark','잠실야구장','열린 타원 관중석과 야구 다이아몬드, 전광판.','지붕 띠를 제거해 야구 필드와 관중석을 확인하는 컷어웨이.'),('lotte','롯데월드타워','위로 좁아지는 은빛 곡면 타워와 수직 리브.','파노라마 창과 유리 바닥 구역, 전망 망원경.'),('sebitseom','세빛섬','물 위의 타원 파빌리온 3개와 연결 보행교.','수변을 바라보는 긴 창과 카페 테이블, 서비스 카운터.')]
shops=[('gyeongdong','경동시장','시장 입구와 붉은 차양을 단 양쪽 상점군.','양쪽 약재·곡물 매대와 중앙 통로.'),('itaewon','이태원 거리','벽돌 입면, 야외 테이블과 연결 전구의 펍.','목재 바와 병 진열, 바 스툴·테이블.'),('karaoke','홍대 코인노래방','푸른 간판과 큰 입구를 가진 도심 상점.','4개 노래방 구역, 화면·소파·테이블·마이크.'),('clawshop','홍대 인형뽑기 가게','분홍 간판과 발광 입구, 넓은 쇼윈도.','6개 뽑기 기계와 조작 패널, 인형 진열.'),('furniture','논현 가구 쇼룸 · AEKI','논현 가구거리 사진을 참고한 유리 쇼룸. AEKI 가상 매장명 사용.','소파 세트와 식탁, 진열 선반을 배치한 쇼룸.')]
parks=[('changpowon','서울창포원','습지 연못과 꺾인 목재 산책로, 붓꽃 군락.',''),('hwarangdae','화랑대 철도공원','레일과 전시 객차, 작은 역사와 나무.','마주 보는 긴 좌석과 손잡이 봉을 가진 전시 객차 내부.'),('seokchon','석촌호수','타원형 호수와 순환 산책로, 벚나무와 수변 계단.',''),('amsa','암사동 유적','짚 지붕 움집 3개와 연결 길.','목재 골조, 화덕 돌과 토기를 가진 움집 컷어웨이.'),('nodeul','노들섬','낮은 문화시설 군집과 잔디 마당, 진입 계단.','무대와 LED 벽, 스피커·객석·상부 조명 트러스.'),('license','도봉운전면허시험장','시험 코스와 차선, 교차로·콘, 행정동.','번호가 있는 민원 창구와 대기 좌석.')]
searches=json.loads((ROOT/'references/search-log.json').read_text(encoding='utf-8'))
catalog=json.loads((ROOT/'exports/catalog.json').read_text(encoding='utf-8'))
original_ids={'coex','artscenter','gimpo','botanic','seongsu','myeongdong','boutique','myhome','seoulforest','childrenpark','rosepark','olympic'}
catalog['assets']=[x for x in catalog['assets'] if x['id'] in original_ids]
foot={'ddp':(3.2,2.3),'namsan':(6.5,6),'museum':(4,2.4),'worldcup':(4.8,4),'mokdong':(3,2),'gocheok':(3.2,3.2),'gasan':(2.4,2.4),'assembly':(3,2.4),'b63':(1.8,1.8),'gangnamstn':(1.6,1.6),'ballpark':(2.5,2.9),'lotte':(2.2,2.2),'sebitseom':(1.6,1),'gyeongdong':(3.4,2),'itaewon':(2.6,1.7),'karaoke':(1.7,1.4),'clawshop':(1.2,1.2),'furniture':(2.6,2.2),'changpowon':(3.5,3),'hwarangdae':(3.6,1.8),'seokchon':(3.6,2.3),'amsa':(3.2,2.4),'nodeul':(2.4,1),'license':(4.6,3.4)}
for cat,rows in [('현대 건축·대형 시설',modern),('상점·거리·주택',shops),('공원·야외 시설',parks)]:
    for ident,title,outside,inside in rows:
        item={'id':ident,'title':title,'category':cat,'interior':bool(inside),'reference':next(s['url'] for s in searches if s['id']==ident),'exteriorDescription':outside,'interiorDescription':inside or '야외 시설이며 별도 실내 모델이 없습니다.','legacy_half_extent_xz':foot[ident],'runtime_replaced':False,'provenance':'previous_photo_rebuild_reviewed_and_reused' if ident=='ddp' else 'new_photo_rebuild'}
        item['variants']={v:{'glb':f'exports/{ident}_{v}.glb','blend':f'sources/{ident}_{v}.blend','preview':f'renders/{ident}_{v}.png'} for v in (['exterior','interior'] if inside else ['exterior'])}
        catalog['assets'].append(item)
for item in catalog['assets']:
    item.setdefault('provenance','new_photo_rebuild')
    if item['id']=='olympic':item['extra_outside_requested_categories']=True
    meta_path=ROOT/'exports'/f"{item['id']}_exterior.json"
    if meta_path.exists():
        meta=json.loads(meta_path.read_text());w,d,_=meta['dimensions_blender_xyz_m'];hw,hd=item['legacy_half_extent_xz'];item['recommended_uniform_scale']=round(min(2*hw/w,2*hd/d),5)
catalog.update({'locations':36,'requested_inventory_locations':35,'new_models':64,'reused_previous_models':2,'exteriors':36,'interiors':30,'total_models':66})
(ROOT/'exports/catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2),encoding='utf-8')
lines=['# 실제 Google 사진 검색 기록','',f'검색 {len(searches)}건. 결과 화면 PNG와 접근성 텍스트는 작업 폴더 references에 저장. ZIP에는 URL 기록만 수록.','']
for s in searches:lines.append(f"- [{s['query']}]({s['url']}) · `{s['id']}.png`")
(ROOT/'docs/REFERENCES.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
print('EXTENDED_CATALOG',len(catalog['assets']),catalog['total_models'])
