-- remove_gate_landmarks
-- 흥인지문 · 숭례문 랜드마크를 섬에서 뺌 (frontend 지도에서 같이 지움)
--  퀘스트 목표 행은 지우지 않고 active=false 로 숨긴다: quest_run_checkpoints 가 FK 로 가리켜서 지우면 도착 기록까지 사라짐.
--  QuestService 는 active 인 목표만 보여 주고 · 세고 · 도착받는다. 기존 UUID · 진행 · 보상 기록은 그대로 둔다.
ALTER TABLE quest_checkpoints ADD COLUMN active BOOLEAN NOT NULL DEFAULT true;

-- 두 성문 목표: 이야기 퀘스트(SEOUL_FIRST_2)와 거기서 복사된 데일리(DAILY_GATES) · 반복(REPEAT_GATE_PATROL) 목표 모두 (V26 · V27)
UPDATE quest_checkpoints SET active=false WHERE code IN ('SUNGNYEMUN','HEUNGINJIMUN');

-- 성문만 도는 데일리 · "성문 순찰" 반복 퀘스트는 내림. status 가 'ACTIVE' 가 아니면 수첩 · 수락 · 일일 순환에서 빠진다 (행은 남김).
UPDATE quest_definitions SET status='RETIRED' WHERE code IN ('DAILY_GATES','REPEAT_GATE_PATROL');
--  진행 중이던 실행은 더 끝낼 수 없어 만료. 이미 다 채운(READY_TO_CLAIM) 실행은 claim 이 퀘스트 상태를 안 보므로 그대로 받을 수 있다.
UPDATE quest_runs r SET status='EXPIRED'
FROM quest_definitions q
WHERE r.quest_definition_id=q.id AND q.code IN ('DAILY_GATES','REPEAT_GATE_PATROL') AND r.status IN ('ACCEPTED','IN_PROGRESS');

-- 이야기 퀘스트 2단계는 DDP 하나만 남김 (체인 순서 · 선행 잠금 · 보상 60벨 · 코드는 그대로)
UPDATE quest_definitions SET
    title='DDP 찾아가기',
    description='동쪽 DDP 안내판 찾아가기',
    dialog='{"offer":["이번엔 동쪽으로 가 보자!","은빛 건물 DDP까지!\n지도(M)를 보면서 찾아가 봐."],
      "progress":["DDP는 동쪽이야.\n멀면 택시(T)를 불러도 돼!"],
      "complete":["DDP까지 찾았구나! 그 북쪽 경동시장의 보리도\n과일 심부름꾼을 찾고 있대."]}'::jsonb
WHERE code='SEOUL_FIRST_2';
UPDATE quest_definitions SET dialog=jsonb_set(dialog,'{complete,1}','"다음엔 동쪽 DDP에 가 보자. 다시 말 걸어 줘!"')
WHERE code='SEOUL_FIRST_1' AND dialog->'complete'->>1 LIKE '%성문%';

-- 숨긴 목표가 있던 퀘스트의 targetCount 를 남은 목표 수로 (수락 시 목표 수는 QuestService 가 active 목표로 다시 셈)
UPDATE quest_definitions q SET objective_config=q.objective_config || jsonb_build_object('targetCount',
 (SELECT count(*) FROM quest_checkpoints c WHERE c.quest_definition_id=q.id AND c.active))
WHERE EXISTS (SELECT 1 FROM quest_checkpoints c WHERE c.quest_definition_id=q.id AND NOT c.active);

-- 진행 중인 SEOUL_FIRST_2 실행: 목표 수 · 진행도를 남은 목표 기준으로 다시 잡음. 남은 목표를 이미 다 찍었으면 바로 보상 받기.
UPDATE quest_runs r SET
    target_count=t.target,
    current_count=t.reached,
    status=CASE WHEN t.reached>=t.target THEN 'READY_TO_CLAIM' ELSE r.status END
FROM (
    SELECT r2.id,
        (SELECT count(*) FROM quest_checkpoints c WHERE c.quest_definition_id=r2.quest_definition_id AND c.active)::int AS target,
        (SELECT count(*) FROM quest_run_checkpoints rc JOIN quest_checkpoints c ON c.id=rc.checkpoint_id
          WHERE rc.quest_run_id=r2.id AND c.active)::int AS reached
    FROM quest_runs r2 JOIN quest_definitions q ON q.id=r2.quest_definition_id
    WHERE q.status='ACTIVE' AND r2.status IN ('ACCEPTED','IN_PROGRESS')
      AND EXISTS (SELECT 1 FROM quest_checkpoints c WHERE c.quest_definition_id=q.id AND NOT c.active)
) t
WHERE r.id=t.id AND t.target>0;
