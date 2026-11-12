package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * F1 그랑프리 서버 인정 결과 (6번 작업 1장 2안).
 *
 * <p>경기는 방장 브라우저(P2P)에서 돌지만 포인트 · 시즌 · 보상은 이 서비스가 쓴 {@code f1_race_results} 만 본다.
 * 브라우저가 보낸 순위 · 시즌 JSON({@code PUT /season}) 은 화면 표시용이다.
 * <ul>
 *   <li>서버 인정 완주: 그 판에서 검증된 내 SELF 랩 수 ≥ 판 랩 수, 앞 {@code laps} 개 랩 합 ≤ (끝난 시각 − 출발 시각) + {@link F1LapCheckService#CLOCK_SLACK}.
 *       (결승선 뒤 쿨다운 랩도 LapTimer 가 보고하므로 "=" 대신 앞 laps 개만 센다)</li>
 *   <li>순위: 서버 인정 완주자끼리 랩 합 오름차순 (같으면 마지막 랩을 먼저 보고한 사람, 그다음 회원 id).</li>
 *   <li>포인트: 사람 참가자가 2명 이상인 판만 F1 표 (25-18-15-…). AI 상대 순위는 서버가 확인할 수 없어 혼자 판은 0.</li>
 *   <li>미완주 · 이탈: finished=false, 순위 · 포인트 없음.</li>
 * </ul>
 * 판 잠금(FOR UPDATE) 안에서 다시 계산해 덮어쓴다 (판 + 회원 유니크). 끝난 뒤 {@link F1LapCheckService#CLOCK_SLACK} 이 지나면 랩을 받지 않아 결과가 굳는다.
 */
@Service
public class F1RaceResultService {
    private static final Logger log = LoggerFactory.getLogger(F1RaceResultService.class);
    /** F1 포인트 (1~10위) */
    static final int[] POINTS = {25, 18, 15, 12, 10, 8, 6, 4, 2, 1};

    private final JdbcClient db;

    public F1RaceResultService(JdbcClient db) {
        this.db = db;
    }

    /** 결과 한 줄 (판 + 회원). */
    public record Result(UUID playerId, String nickname, boolean finished, int verifiedLaps, BigDecimal totalTime, Integer position,
                         int finishers, int points) {
    }

    private record Entry(UUID player, String peer) {
    }

    private record Lap(BigDecimal time, OffsetDateTime at) {
    }

    private record Scored(Entry entry, int count, BigDecimal total, OffsetDateTime lastAt, boolean finished) {
    }

    /** 판을 다시 정산한다. 호출자가 f1_races 행을 잠근 트랜잭션 안에서 부른다. 랩 수가 없는 판(연습 · 옛 화면)은 결과 없음. */
    void settle(UUID raceId) {
        record Race(String track, Integer laps, OffsetDateTime createdAt, OffsetDateTime endedAt) {
        }
        Race race = db.sql("SELECT track_id, laps, created_at, ended_at FROM f1_races WHERE id=?").param(raceId)
                .query((rs, i) -> new Race(rs.getString(1), (Integer) rs.getObject(2, Integer.class), rs.getObject(3, OffsetDateTime.class),
                        rs.getObject(4, OffsetDateTime.class))).single();
        if (race.laps() == null || race.endedAt() == null) return;
        BigDecimal limit = BigDecimal.valueOf(Duration.between(race.createdAt(), race.endedAt()).toMillis()).movePointLeft(3)
                .add(F1LapCheckService.CLOCK_SLACK);
        List<Entry> entries = db.sql("SELECT player_id, peer_id FROM f1_race_entries WHERE race_id=? AND player_id IS NOT NULL AND NOT agent ORDER BY peer_id")
                .param(raceId).query((rs, i) -> new Entry(rs.getObject(1, UUID.class), rs.getString(2))).list();
        List<Scored> scored = new ArrayList<>();
        for (Entry e : entries) {
            List<Lap> laps = db.sql("""
                    SELECT lap_time, created_at FROM f1_race_laps
                    WHERE race_id=? AND reporter_id=? AND source='SELF' AND verified ORDER BY created_at, id
                    """).params(raceId, e.player()).query((rs, i) -> new Lap(rs.getBigDecimal(1), rs.getObject(2, OffsetDateTime.class))).list();
            if (laps.size() < race.laps()) {
                scored.add(new Scored(e, laps.size(), null, null, false));
                continue;
            }
            List<Lap> counted = laps.subList(0, race.laps());
            BigDecimal total = counted.stream().map(Lap::time).reduce(BigDecimal.ZERO, BigDecimal::add);
            boolean inTime = total.compareTo(limit) <= 0;
            if (!inTime) log.warn("f1 finish rejected race={} player={} total={} limit={}", raceId, e.player(), total, limit);
            scored.add(new Scored(e, laps.size(), inTime ? total : null, counted.getLast().at(), inTime));
        }
        List<Scored> finishers = scored.stream().filter(Scored::finished)
                .sorted(Comparator.comparing(Scored::total).thenComparing(Scored::lastAt).thenComparing(s -> s.entry().player())).toList();
        boolean multi = entries.size() >= 2;
        db.sql("DELETE FROM f1_race_results WHERE race_id=?").param(raceId).update();
        for (Scored s : scored) {
            Integer position = s.finished() ? finishers.indexOf(s) + 1 : null;
            int points = position != null && multi && position <= POINTS.length ? POINTS[position - 1] : 0;
            db.sql("""
                    INSERT INTO f1_race_results(race_id, player_id, peer_id, track_id, finished, verified_laps, total_time, position, finishers, points, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(raceId, s.entry().player(), s.entry().peer(), race.track(), s.finished(), s.count(), s.total(), position,
                    finishers.size(), points, race.endedAt()).update();
        }
        settleAgents(raceId, race.track(), race.laps(), finishers.size(), race.endedAt());
        log.info("f1 race settled race={} entries={} finishers={}", raceId, entries.size(), finishers.size());
    }

    /**
     * 에이전트 결과 줄 (agent=true): 방장이 끝날 때 보낸 그리드 순위 그대로. 사람 순위 · 포인트와 섞지 않고 포인트는 0.
     * finishers = 사람 + 에이전트 완주 수 (에이전트 경험치는 같이 달린 차 수로). 순위를 못 받은 에이전트는 미완주.
     */
    private void settleAgents(UUID raceId, String track, int laps, int humanFinishers, OffsetDateTime endedAt) {
        record AgentRow(UUID player, String peer, Integer position, boolean finished, BigDecimal time) {
        }
        List<AgentRow> rows = db.sql("SELECT player_id, peer_id, agent_position, coalesce(agent_finished, false), agent_time FROM f1_race_entries WHERE race_id=? AND agent")
                .param(raceId).query((rs, i) -> new AgentRow(rs.getObject(1, UUID.class), rs.getString(2), (Integer) rs.getObject(3, Integer.class),
                        rs.getBoolean(4), rs.getBigDecimal(5))).list();
        if (rows.isEmpty()) return;
        int finishers = humanFinishers + (int) rows.stream().filter(r -> r.finished() && r.position() != null && r.time() != null).count();
        for (AgentRow r : rows) {
            boolean finished = r.finished() && r.position() != null && r.time() != null;
            db.sql("""
                    INSERT INTO f1_race_results(race_id, player_id, peer_id, track_id, finished, verified_laps, total_time, position, finishers, points, created_at, agent)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, true)
                    """).params(raceId, r.player(), r.peer(), track, finished, finished ? laps : 0, finished ? r.time() : null, finished ? r.position() : null,
                    finishers, endedAt).update();
        }
    }

    /** 판 결과 (서버 순위 → 미완주). 다음 단계(공통 경험치 · 시즌)가 이 결과만 쓴다. 에이전트 줄은 빼고 사람만. */
    public List<Result> results(UUID raceId) {
        return db.sql("""
                SELECT r.player_id, p.nickname, r.finished, r.verified_laps, r.total_time, r.position, r.finishers, r.points
                FROM f1_race_results r JOIN players p ON p.id = r.player_id
                WHERE r.race_id=? AND NOT r.agent ORDER BY r.position NULLS LAST, r.verified_laps DESC, p.nickname
                """).param(raceId).query((rs, i) -> new Result(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getInt(4),
                        rs.getBigDecimal(5), (Integer) rs.getObject(6, Integer.class), rs.getInt(7), rs.getInt(8))).list();
    }
}
