-- agent_chat_style_profile
-- 2026-11-07: 사람 채팅 원문을 대사 후보로 넣던 학습(source=user_chat)을 멈추고, 말투 특징 집계만 남긴다.
-- 이미 들어간 사람 원문 후보는 지운다 (사용 이력의 template_id 는 ON DELETE SET NULL).
DELETE FROM agent_utterance_templates WHERE source = 'user_chat';

-- 말투 집계: 원문 · 닉네임 · 개인정보 없이 비율과 구간만. scope = 'all' | 'place:<장소>'
CREATE TABLE agent_chat_style_profile (
    scope          VARCHAR(60) PRIMARY KEY,
    samples        INTEGER     NOT NULL,
    polite_ratio   REAL        NOT NULL,
    casual_ratio   REAL        NOT NULL,
    avg_length     REAL        NOT NULL,
    length_bucket  VARCHAR(8)  NOT NULL,
    laugh_ratio    REAL        NOT NULL,
    emoticon_ratio REAL        NOT NULL,
    question_ratio REAL        NOT NULL,
    exclaim_ratio  REAL        NOT NULL,
    short_ratio    REAL        NOT NULL,
    chats_per_hour REAL        NOT NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_chat_style_bucket CHECK (length_bucket IN ('short', 'medium', 'long'))
);

-- 답변권 · 먼저 말 걸기 기록: 한 메시지에는 에이전트 한 명만, 빈도 제한 판정용 (원문 없음)
CREATE TABLE agent_chat_claims (
    message_key           VARCHAR(120) PRIMARY KEY,
    agent_player_id       UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    kind                  VARCHAR(10)  NOT NULL,
    counterpart_player_id UUID         REFERENCES players (id) ON DELETE SET NULL,
    claimed_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_chat_claim_kind CHECK (kind IN ('reply', 'opener'))
);
CREATE INDEX ix_agent_chat_claims_time ON agent_chat_claims (claimed_at);
CREATE INDEX ix_agent_chat_claims_agent ON agent_chat_claims (agent_player_id, kind, claimed_at DESC);
