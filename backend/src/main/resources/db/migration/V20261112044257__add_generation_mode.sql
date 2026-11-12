-- add_generation_mode
--
-- AI 자동차 2단계: 생성 작업에 "어떤 모드로 만들었나"를 영구 저장한다.
--
--   LEGACY          기존 화면 · 기존 클라이언트 · 운영자 작업 (이 마이그레이션 전 행 전부)
--   GAME_DESIGN     손그림 · 직접 만든 자동차 그림 -> 게임 디자인 (베타)
--   REALISTIC_PHOTO 실제 자동차 사진 -> 실사 형태 (베타)
--
-- 지금은 세 모드 모두 같은 Hunyuan 파이프라인을 쓴다. 다음 단계에서 모드마다 다른 모델을 붙이기 위한 경로 분리다.
-- 롤백(베타 플래그 OFF) 때도 이 컬럼 · 값은 지우지 않는다.
--
-- 기본값 LEGACY 로 기존 행을 채운다. ADD COLUMN ... DEFAULT 상수는 PostgreSQL 11+ 에서 표를 다시 쓰지 않는다.

ALTER TABLE generation_jobs
    ADD COLUMN generation_mode VARCHAR(20) NOT NULL DEFAULT 'LEGACY';

ALTER TABLE generation_jobs ADD CONSTRAINT ck_generation_job_mode CHECK (
    generation_mode IN ('LEGACY', 'GAME_DESIGN', 'REALISTIC_PHOTO'));
