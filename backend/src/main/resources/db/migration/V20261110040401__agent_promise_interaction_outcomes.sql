-- 약속 수락·완료·실패·복구 결과를 관계 신뢰도에 반영한다.
ALTER TABLE agent_interactions
    ALTER COLUMN outcome TYPE VARCHAR(16);

ALTER TABLE agent_interactions
    DROP CONSTRAINT ck_agent_interaction_outcome;

ALTER TABLE agent_interactions
    ADD CONSTRAINT ck_agent_interaction_outcome CHECK (
        outcome IS NULL OR outcome IN (
            'win', 'lose', 'draw',
            'accepted', 'declined', 'completed', 'failed', 'no_show', 'repaired'
        )
    );

ALTER TABLE agent_social_plans
    ADD COLUMN replan_count SMALLINT NOT NULL DEFAULT 0,
    ADD CONSTRAINT ck_agent_social_plan_replan_count CHECK (replan_count BETWEEN 0 AND 1);
