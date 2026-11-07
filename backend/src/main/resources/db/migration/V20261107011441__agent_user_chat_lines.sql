-- agent_user_chat_lines
-- 실제 유저 공개 채팅에서 배운 대사 후보 (docs/designs/agent-utterances.md "유저 채팅에서 배우기").
-- source 'user_chat': 사람(에이전트 · 관리자 제외) 공개 채팅 중 금칙어 · 숫자 · 링크 · 닉네임 · 개인정보가 없는 짧은 말만.
-- 13자 이상은 서로 다른 사람 2명 이상이 한 말만 (한 사람 고유의 문장을 베끼지 않음). 누가 했는지는 남기지 않는다.
-- SMALL_TALK: 받은 말 없이 먼저 거는 혼잣말 · 잡담.

ALTER TABLE agent_utterance_templates DROP CONSTRAINT ck_agent_utt_source;
ALTER TABLE agent_utterance_templates ADD CONSTRAINT ck_agent_utt_source CHECK (source IN ('seed', 'ai', 'admin', 'user_chat'));

ALTER TABLE agent_utterance_templates DROP CONSTRAINT ck_agent_utt_intent;
ALTER TABLE agent_utterance_templates ADD CONSTRAINT ck_agent_utt_intent CHECK (intent IN ('CALL_NAME', 'GREETING', 'WHAT_DOING', 'WHERE_ARE_YOU', 'WHY',
    'INVITE', 'INVITE_ACCEPT', 'INVITE_DECLINE', 'ACTIVITY_COMMENT', 'GOAL_PROGRESS', 'RECENT_EVENT', 'FOLLOW_UP', 'ACKNOWLEDGE', 'UNKNOWN',
    'SMALL_TALK'));

CREATE INDEX ix_agent_utt_source ON agent_utterance_templates (source, created_at DESC);
