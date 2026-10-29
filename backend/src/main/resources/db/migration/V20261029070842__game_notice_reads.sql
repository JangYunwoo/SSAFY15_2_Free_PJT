-- 📢 게임 공지 읽음 (메일처럼). 폰 '공지' 앱에서 눌러 본 공지 · [모두 읽음] 한 공지가 여기 남는다.
--  플레이 화면에 잠깐 뜬 것([확인] 커서 player_notice_cursors)과는 따로 센다.
--  가입하기 전에 올라온 공지는 행이 없어도 읽은 것으로 친다 (새 회원에게 옛 공지를 안 읽음으로 쌓지 않게)

CREATE TABLE player_notice_reads (
    player_id UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    notice_id BIGINT      NOT NULL REFERENCES game_notices (id) ON DELETE CASCADE,
    read_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, notice_id)
);
CREATE INDEX idx_player_notice_reads_notice ON player_notice_reads (notice_id);
