-- AI 레이스 · 연습 판은 순위를 서버가 확인할 수 없어 finish_rank 를 비워 둔다 (020225b5).
-- 그런데 V20261023143043 의 CHECK 는 완주면 finish_rank 도 있어야 해서 그런 판 저장이 500 이었다.
-- 완주 판은 기록 시간만 있으면 되게 바꾼다 (랭크전 순위는 서버가 계산해 그대로 채운다).
ALTER TABLE racing_results DROP CONSTRAINT racing_results_check;
ALTER TABLE racing_results ADD CONSTRAINT racing_results_check CHECK (dnf OR finish_time IS NOT NULL);
