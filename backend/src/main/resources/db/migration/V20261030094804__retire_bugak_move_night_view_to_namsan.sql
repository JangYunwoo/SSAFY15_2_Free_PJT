-- retire_bugak_move_night_view_to_namsan
-- 2026-10-30: 서울 야경을 북악 팔각정 → 남산서울타워 전망대로 옮기고 팔각정 랜드마크를 섬에서 뺀다
--  (frontend tour.js · landmarks.js namsan '전망대 올라가기' · 북악스카이웨이 도로와 언덕은 그대로)
--  야경 체크포인트는 code(BUGAK_NIGHT)를 그대로 두어 계정별 퀘스트 진행 · 보상 기록이 이어진다.
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾼다.

-- 야경 체크포인트: 이야기 퀘스트 목표 = 건물 입구 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  남산 입구(언덕길 서쪽) · 낮 체크포인트 NAMSAN 과 같은 자리 (전망대 엘리베이터는 입구에서 4.5칸 안쪽)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z), label='남산타워 야경'
FROM (VALUES
 ('BUGAK_NIGHT','namsan',-2,24)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- 처음 퀘스트 4편: 제목 · 설명 · 대사
UPDATE quest_definitions
SET title='남산타워 야경',
    description='해가 진 뒤 남산서울타워 전망대에서 서울섬 야경 보기',
    dialog='{"offer":["남산서울타워 서쪽에 전망대 엘리베이터가 있는 거 알지?","해가 진 뒤(저녁 8시~새벽 5시)에 올라가 보면\n섬 전체가 반짝반짝해!"],"progress":["남산타워 야경은 밤에만 기록돼.\n오른쪽 위 시계가 저녁 8시를 넘기면 가 봐!"],"complete":["야경 정말 예쁘지? 이제 너도 서울섬 안내원이야!","한강 쪽의 물결도 너를 기다리고 있을 거야."]}'::jsonb
WHERE code='SEOUL_FIRST_4';

-- 일일 퀘스트: 야경 산책
UPDATE quest_definitions
SET title='남산타워 야경 산책',
    description='섬 시각 저녁 8시~새벽 5시에 남산타워 야경을 확인해 주세요.',
    dialog=jsonb_set(dialog,'{offer}',jsonb_build_array('섬 시각 저녁 8시~새벽 5시에 남산타워 야경을 확인해 주세요.'))
WHERE code='DAILY_NIGHT_VIEW';

-- 섬에서 뺀 곳: 장소와 계정별 방문 기록을 지움 (V20261029140150 · 은평한옥마을 · 서울역을 뺄 때와 같은 방식)
DELETE FROM player_place_discoveries WHERE place_code='bugak';
DELETE FROM story_discoverable_places WHERE place_code='bugak';
