package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;

/**
 * F1 그랑프리 랩 교차 검증 (S9, docs/designs/server-scale-and-admin.md D-4).
 *
 * <p>경기는 방장 브라우저(PeerJS P2P)에서 돌아 서버가 직접 볼 수 없다. 그래서 두 사람이 따로 보고한 같은 랩을 맞춰 본다.
 * <ol>
 *   <li>방장이 출발할 때 {@code POST /races {trackId}} → raceId (방 계획에 실어 모두에게 보냄)</li>
 *   <li>방장 브라우저는 모든 사람 차의 랩을 {@code source=HOST, peerId} 로 보고</li>
 *   <li>각자 브라우저는 자기 랩을 {@code source=SELF, peerId(내 피어), lapKey} 로 보고 — 그 피어는 처음 보고한 회원에게 묶인다</li>
 *   <li>같은 판 · 같은 피어의 HOST · SELF 랩이 {@link #TOLERANCE} 안이면 둘 다 verified, 그 회원의 최고 랩도 verified 로</li>
 * </ol>
 * 방장 자기 랩 · 혼자 달린 판(화면이 출발할 때 같은 {@code POST /races} 로 판을 받음)은 따로 보는 사람이 없어
 * 카트 혼자 티켓처럼 서버 시간으로 본다: 그 판에서 검증된 내 랩 합 + 이 랩 ≤ 판을 만든 뒤 지난 서버 시간 + {@link #CLOCK_SLACK},
 * 검증된 랩 수 &lt; {@link #MAX_OWN_LAPS}. 통과하면 verified (같은 시간을 두 번 쓸 수 없어 한 판에서 낼 수 있는 랩이 정해진다).
 * 트랙별 최소 랩 아래는 어느 경로든 거절.
 * 순위({@link #ranking})에는 verified 만, 아닌 기록은 내 화면(state)에만.
 */
@Service
public class F1LapCheckService {
    private static final Logger log = LoggerFactory.getLogger(F1LapCheckService.class);
    /** 방장 보고와 본인 보고의 허용 오차 (초). 방장은 110ms 늦게 보간한 위치로 재고, 프레임 간격만큼 어긋난다. */
    static final BigDecimal TOLERANCE = new BigDecimal("0.5");
    /** 판을 만든 뒤 보고를 받는 시간 (78랩 모나코도 2시간 안) */
    static final Duration RACE_TTL = Duration.ofHours(6);
    /** 사람이 낼 수 없는 평균 속도 (km/h). 실제 F1 랩 기록 평균은 약 160(모나코)~265(몬차). */
    static final int MAX_AVG_KMH = 360;
    /** 방장 · 혼자 랩 시간 검사의 여유 (초): 화면 시계와 서버 시계 차이 · 요청 지연. */
    static final BigDecimal CLOCK_SLACK = new BigDecimal("2");
    /** 한 판에서 서버 시간으로 검증하는 내 랩 수 상한 (78랩 모나코 + 연습 여유). */
    static final int MAX_OWN_LAPS = 120;
    /**
     * 서킷 길이(km), 화면 racing/f1gp/world/tracks/index.ts 의 lengthKm 와 같아야 한다.
     * 최소 랩 = max(20초, 길이 / 360km/h). 예: 모나코 3.3km → 33초 (실제 기록 72초), 스파 7.0km → 70초.
     */
    static final Map<String, Double> TRACK_KM = Map.ofEntries(
            Map.entry("test", 1.2), Map.entry("melbourne", 5.3), Map.entry("shanghai", 5.5), Map.entry("suzuka", 5.8),
            Map.entry("sakhir", 5.4), Map.entry("jeddah", 6.2), Map.entry("miami", 5.4), Map.entry("montreal", 4.4),
            Map.entry("monaco", 3.3), Map.entry("catalunya", 4.7), Map.entry("spielberg", 4.3), Map.entry("silverstone", 5.9),
            Map.entry("spa", 7.0), Map.entry("budapest", 4.4), Map.entry("zandvoort", 4.3), Map.entry("monza", 5.8),
            Map.entry("madrid", 5.5), Map.entry("baku", 6.0), Map.entry("singapore", 4.9), Map.entry("austin", 5.5),
            Map.entry("mexicocity", 4.3), Map.entry("saopaulo", 4.3), Map.entry("lasvegas", 6.2), Map.entry("lusail", 5.4),
            Map.entry("yasmarina", 5.3));
    private static final Pattern PEER = Pattern.compile("[A-Za-z0-9_-]{1,64}");

    /** 한 판 참가 피어 상한 (F1 그리드 22대). */
    static final int MAX_ENTRIES = 22;

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final F1RaceResultService results;
    private final RacingAgentDrivers agentDrivers;

    public F1LapCheckService(JdbcClient db, PlatformTransactionManager txManager, F1RaceResultService results, RacingAgentDrivers agentDrivers) {
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.results = results;
        this.agentDrivers = agentDrivers;
    }

    /** 에이전트 자리 피어 (화면 AI 차) */
    static String agentPeer(UUID agent) {
        return "agent-" + agent;
    }

    /**
     * 판 만들기. laps 가 있으면 끝날 때 서버 결과를 낸다. hostPeerId · peers 를 주면 참가 피어 목록을 고정한다
     * (방장 피어는 방장에게 묶이고, 다른 피어는 처음 SELF 보고한 회원에게 묶인다. 목록 밖 피어 보고는 거절).
     */
    public record NewRace(String trackId, Integer laps, String hostPeerId, List<String> peers, List<UUID> agents) {
        public NewRace(String trackId) {
            this(trackId, null, null, null, null);
        }

        public NewRace(String trackId, Integer laps, String hostPeerId, List<String> peers) {
            this(trackId, laps, hostPeerId, peers, null);
        }
    }

    /** 판 끝 보고 (방장 · 혼자): 에이전트 자리의 화면 순위. 사람 결과는 서버가 랩으로 따로 매긴다. */
    public record FinishReport(List<AgentPlace> agents) {
    }

    /** position: 그리드 전체에서의 순위 (1~), time: 화면이 잰 완주 시간 (초, 없으면 판 시간) */
    public record AgentPlace(UUID playerId, Integer position, Boolean finished, BigDecimal time) {
    }

    public record Race(UUID raceId, String trackId) {
    }

    /** valid=false: 트랙 리밋 · 리셋으로 지워진 랩 (완주 판정에만 세고 최고 랩에는 안 씀). 없으면 true. */
    public record LapReport(String source, String peerId, String lapKey, BigDecimal lap, Boolean valid) {
        public LapReport(String source, String peerId, String lapKey, BigDecimal lap) {
            this(source, peerId, lapKey, lap, null);
        }
    }

    public record LapResult(boolean verified) {
    }

    public record RankingEntry(int rank, String nickname, BigDecimal lap) {
    }

    /** 트랙 최소 랩 (초). 모르는 트랙이면 null. */
    static BigDecimal minLap(String trackId) {
        Double km = trackId == null ? null : TRACK_KM.get(trackId);
        if (km == null) return null;
        BigDecimal byLength = BigDecimal.valueOf(km * 3600 / MAX_AVG_KMH).setScale(3, RoundingMode.CEILING);
        return byLength.max(F1GrandPrixService.MIN_LAP);
    }

    /** lapKey "best:<차>:<트랙>" 의 트랙 */
    static String trackOf(String lapKey) {
        return lapKey == null ? null : lapKey.substring(lapKey.lastIndexOf(':') + 1);
    }

    /** 트랙별 최소 랩보다 빠르면 거절 (PUT best-laps 도 같이 씀). */
    static void checkMinLap(String trackId, BigDecimal lap) {
        BigDecimal min = minLap(trackId);
        if (min != null && lap.compareTo(min) < 0) throw invalid("lap", "이 서킷에서 " + min + "초보다 빠른 랩은 받지 않습니다.");
    }

    public Race createRace(UUID host, NewRace body) {
        String track = body == null ? null : body.trackId();
        if (minLap(track) == null) throw invalid("trackId", "없는 서킷입니다.");
        Integer laps = body.laps();
        if (laps != null && (laps < 1 || laps > 80)) throw invalid("laps", "1~80 입니다.");
        List<String> peers = new ArrayList<>();
        if (body.hostPeerId() != null) peers.add(body.hostPeerId());
        if (body.peers() != null) for (String p : body.peers()) if (!peers.contains(p)) peers.add(p);
        if (!peers.isEmpty() && body.hostPeerId() == null) throw invalid("hostPeerId", "참가 피어를 보내면 방장 피어도 필요합니다.");
        if (peers.size() > MAX_ENTRIES) throw invalid("peers", MAX_ENTRIES + "명까지입니다.");
        for (String p : peers) if (p == null || !PEER.matcher(p).matches()) throw invalid("peers", "올바르지 않은 피어입니다.");
        List<UUID> agents = body.agents() == null ? List.of()
                : body.agents().stream().filter(a -> a != null && !a.equals(host)).distinct().toList();
        if (!agents.isEmpty() && (laps == null || peers.isEmpty())) throw invalid("agents", "랩 수 · 방장 피어가 있는 레이스에만 넣습니다.");
        if (peers.size() + agents.size() > MAX_ENTRIES) throw invalid("agents", MAX_ENTRIES + "대까지입니다.");
        UUID id = UUID.randomUUID();
        return tx.execute(status -> {
            db.sql("INSERT INTO f1_races(id, host_player_id, track_id, created_at, laps, fixed_entries) VALUES (?, ?, ?, ?, ?, ?)")
                    .params(id, host, track, Instant.now().atOffset(ZoneOffset.UTC), laps, !peers.isEmpty()).update();
            for (String p : peers)
                db.sql("INSERT INTO f1_race_entries(race_id, peer_id, player_id) VALUES (?, ?, ?)")
                        .params(id, p, p.equals(body.hostPeerId()) ? host : null).update();
            // 에이전트: 이 회원이 받아 간 에이전트만 (아니면 판은 그대로, 에이전트 없이)
            if (!agents.isEmpty()) {
                if (agentDrivers.claim(host, agents)) {
                    for (UUID a : agents)
                        db.sql("INSERT INTO f1_race_entries(race_id, peer_id, player_id, agent) VALUES (?, ?, ?, true)").params(id, agentPeer(a), a).update();
                } else log.warn("f1 agents rejected race={} host={} agents={}", id, host, agents.size());
            }
            return new Race(id, track);
        });
    }

    private record RaceRow(UUID host, String track, OffsetDateTime createdAt, OffsetDateTime endedAt, boolean fixed) {
    }

    private RaceRow lockRace(UUID raceId) {
        return db.sql("SELECT host_player_id, track_id, created_at, ended_at, fixed_entries FROM f1_races WHERE id=? FOR UPDATE").param(raceId)
                .query((rs, i) -> new RaceRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, OffsetDateTime.class),
                        rs.getObject(4, OffsetDateTime.class), rs.getBoolean(5)))
                .optional().orElseThrow(() -> invalid("raceId", "없는 판입니다."));
    }

    /** 끝난 판은 끝난 뒤 CLOCK_SLACK 까지만 늦은 보고를 받는다 (그 뒤 결과가 굳음). */
    private static boolean closed(RaceRow race, Instant now) {
        if (Duration.between(race.createdAt().toInstant(), now).compareTo(RACE_TTL) > 0) return true;
        return race.endedAt() != null
                && now.isAfter(race.endedAt().toInstant().plusMillis(CLOCK_SLACK.movePointRight(3).longValue()));
    }

    /**
     * 방장(혼자 판이면 본인)이 경기가 끝났다고 알림: 끝난 시각을 서버 시계로 한 번만 적고 결과를 정산한다.
     * 다시 보내도 끝난 시각은 그대로, 결과도 같은 판 + 회원 한 줄씩 (멱등).
     */
    public List<F1RaceResultService.Result> finish(UUID me, UUID raceId) {
        return finish(me, raceId, null);
    }

    /** 에이전트 순위는 처음 끝낼 때 한 번만 받는다 (그 뒤 보고는 무시). 받든 안 받든 에이전트는 풀려 쉬는 시간에 들어간다. */
    public List<F1RaceResultService.Result> finish(UUID me, UUID raceId, FinishReport report) {
        return tx.execute(status -> {
            RaceRow race = lockRace(raceId);
            if (!race.host().equals(me)) throw invalid("raceId", "방장만 판을 끝냅니다.");
            if (race.endedAt() == null) {
                if (Duration.between(race.createdAt().toInstant(), Instant.now()).compareTo(RACE_TTL) > 0) throw invalid("raceId", "끝난 판입니다.");
                OffsetDateTime ended = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
                db.sql("UPDATE f1_races SET ended_at=? WHERE id=?").params(ended, raceId).update();
                List<UUID> agents = db.sql("SELECT player_id FROM f1_race_entries WHERE race_id=? AND agent").param(raceId).query(UUID.class).list();
                if (!agents.isEmpty()) {
                    placeAgents(raceId, race, ended, agents, report);
                    agentDrivers.release(agents, agentDrivers.raceCooldown());
                }
            }
            results.settle(raceId);
            return results.results(raceId);
        });
    }

    /**
     * 에이전트 순위 적기: 판에 넣은 에이전트만, 순위는 1~그리드 대수 안에서 겹치지 않게.
     * 판 시간이 이 서킷 최소 랩 × 랩 수보다 짧으면(바로 끝낸 판) 아무것도 적지 않는다. 시간은 최소 ~ 판 시간 + 여유 밖이면 판 시간.
     */
    private void placeAgents(UUID raceId, RaceRow race, OffsetDateTime ended, List<UUID> agents, FinishReport report) {
        if (report == null || report.agents() == null || report.agents().isEmpty()) return;
        Integer laps = db.sql("SELECT laps FROM f1_races WHERE id=?").param(raceId).query(Integer.class).optional().orElse(null);
        BigDecimal min = minLap(race.track());
        if (laps == null || min == null) return;
        BigDecimal elapsed = BigDecimal.valueOf(Duration.between(race.createdAt(), ended).toMillis()).movePointLeft(3);
        BigDecimal fastest = min.multiply(BigDecimal.valueOf(laps));
        if (elapsed.add(CLOCK_SLACK).compareTo(fastest) < 0) {
            log.warn("f1 agent places rejected race={} elapsed={} fastest={}", raceId, elapsed, fastest);
            return;
        }
        int cars = db.sql("SELECT count(*) FROM f1_race_entries WHERE race_id=?").param(raceId).query(Integer.class).single();
        Set<Integer> used = new HashSet<>();
        Set<UUID> seen = new HashSet<>();
        for (AgentPlace p : report.agents()) {
            if (p == null || p.playerId() == null || !agents.contains(p.playerId()) || !seen.add(p.playerId())) continue;
            boolean finished = Boolean.TRUE.equals(p.finished()) && p.position() != null && p.position() >= 1 && p.position() <= cars
                    && used.add(p.position());
            BigDecimal time = p.time() != null && p.time().compareTo(fastest) >= 0 && p.time().compareTo(elapsed.add(CLOCK_SLACK)) <= 0
                    ? p.time().setScale(3, RoundingMode.HALF_UP) : elapsed.max(fastest);
            db.sql("UPDATE f1_race_entries SET agent_position=?, agent_finished=?, agent_time=? WHERE race_id=? AND player_id=? AND agent")
                    .params(finished ? p.position() : null, finished, finished ? time : null, raceId, p.playerId()).update();
        }
    }

    public List<F1RaceResultService.Result> results(UUID raceId) {
        return results.results(raceId);
    }

    /**
     * SELF 보고한 피어가 나(me)의 것인지. 처음 보고면 나에게 묶는다. 고정 목록 밖 피어 · 남의 피어 · 이미 다른 피어를 가진 회원은 거절.
     */
    private void claimPeer(UUID me, UUID raceId, RaceRow race, String peer) {
        Optional<Optional<UUID>> entry = db.sql("SELECT player_id FROM f1_race_entries WHERE race_id=? AND peer_id=? FOR UPDATE")
                .params(raceId, peer).query((rs, i) -> Optional.ofNullable(rs.getObject(1, UUID.class))).optional();
        if (entry.isEmpty() && race.fixed()) throw invalid("peerId", "이 판 참가 피어가 아닙니다.");
        Optional<UUID> owner = entry.flatMap(o -> o);
        if (owner.isPresent()) {
            if (!owner.get().equals(me)) throw invalid("peerId", "다른 사람의 피어입니다.");
            return;
        }
        Optional<String> mine = db.sql("SELECT peer_id FROM f1_race_entries WHERE race_id=? AND player_id=?").params(raceId, me).query(String.class).optional();
        if (mine.isPresent()) throw invalid("peerId", "이 판에서 이미 다른 피어로 달리고 있습니다.");
        if (entry.isEmpty())
            db.sql("INSERT INTO f1_race_entries(race_id, peer_id, player_id) VALUES (?, ?, ?)").params(raceId, peer, me).update();
        else
            db.sql("UPDATE f1_race_entries SET player_id=? WHERE race_id=? AND peer_id=?").params(me, raceId, peer).update();
    }

    private record LapRow(UUID id, UUID reporter, String lapKey, BigDecimal lap) {
    }

    public LapResult report(UUID me, UUID raceId, LapReport body) {
        if (body == null) throw invalid("body", "필요합니다.");
        String source = body.source();
        if (!"HOST".equals(source) && !"SELF".equals(source)) throw invalid("source", "HOST 또는 SELF 입니다.");
        if (body.peerId() == null || !PEER.matcher(body.peerId()).matches()) throw invalid("peerId", "올바르지 않습니다.");
        if (body.lap() == null || body.lap().compareTo(F1GrandPrixService.MAX_LAP) > 0) throw invalid("lap", "올바르지 않습니다.");
        BigDecimal lap = body.lap().setScale(3, RoundingMode.HALF_UP);
        boolean valid = body.valid() == null || body.valid();
        return tx.execute(status -> {
            RaceRow race = lockRace(raceId);
            if (closed(race, Instant.now())) throw invalid("raceId", "끝난 판입니다.");
            checkMinLap(race.track(), lap);
            String lapKey = null;
            if ("HOST".equals(source)) {
                if (!race.host().equals(me)) throw invalid("source", "방장만 HOST 로 보고합니다.");
                if (race.fixed() && db.sql("SELECT count(*) FROM f1_race_entries WHERE race_id=? AND peer_id=?").params(raceId, body.peerId())
                        .query(Integer.class).single() == 0) throw invalid("peerId", "이 판 참가 피어가 아닙니다.");
            } else {
                lapKey = body.lapKey();
                if (lapKey == null || !F1GrandPrixService.LAP_KEY.matcher(lapKey).matches() || !race.track().equals(trackOf(lapKey)))
                    throw invalid("lapKey", "이 판 서킷의 best:<차>:<서킷> 입니다.");
                claimPeer(me, raceId, race, body.peerId());
            }
            UUID id = UUID.randomUUID();
            OffsetDateTime at = Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
            db.sql("INSERT INTO f1_race_laps(id, race_id, peer_id, source, reporter_id, lap_key, lap_time, created_at, valid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(id, raceId, body.peerId(), source, me, lapKey, lap, at, "HOST".equals(source) || valid).update();

            // 방장 자기 랩 (혼자 달린 판 포함): 증인이 없으니 서버 시간으로 (카트 혼자 티켓과 같은 방식)
            if ("SELF".equals(source) && race.host().equals(me)) {
                LapResult own = ownLap(me, raceId, race, id, valid ? lapKey : null, lap, Instant.now(), at);
                if (own.verified() && race.endedAt() != null) results.settle(raceId);
                return own;
            }

            // 반대쪽 보고 중 아직 짝이 없고 오차 안에서 가장 가까운 것. 방장 자기 랩(SELF 보고자 = 방장)은 짝짓지 않는다.
            String other = "HOST".equals(source) ? "SELF" : "HOST";
            Optional<LapRow> match = db.sql("""
                    SELECT id, reporter_id, lap_key, lap_time FROM f1_race_laps
                    WHERE race_id=? AND peer_id=? AND source=? AND NOT verified AND abs(lap_time - ?) <= ?
                    ORDER BY abs(lap_time - ?), created_at LIMIT 1
                    """).params(raceId, body.peerId(), other, lap, TOLERANCE, lap)
                    .query((rs, i) -> new LapRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getBigDecimal(4)))
                    .optional();
            LapRow self = match.map(m -> "SELF".equals(other) ? m : new LapRow(id, me, body.lapKey(), lap)).orElse(null);
            if (self == null || self.reporter().equals(race.host())) return new LapResult(false);
            db.sql("UPDATE f1_race_laps SET verified=true WHERE id IN (?, ?)").params(id, match.get().id()).update();
            boolean selfValid = db.sql("SELECT valid FROM f1_race_laps WHERE id=?").param(self.id()).query(Boolean.class).single();
            if (selfValid) saveVerifiedBest(self.reporter(), self.lapKey(), self.lap(), at);
            if (race.endedAt() != null) results.settle(raceId);
            log.info("f1 lap verified race={} peer={} player={} lap={}", raceId, body.peerId(), self.reporter(), self.lap());
            return new LapResult(true);
        });
    }

    /**
     * 방장 자기 랩 · 혼자 랩: 이 판에서 이미 검증된 내 랩 합 + 이 랩 ≤ 판을 만든 뒤 지난 서버 초 + 여유, 랩 수 상한 안이면 verified.
     * 거절된 랩은 합에 넣지 않는다 (진짜 랩이 나중에 막히지 않게). 판 잠금(FOR UPDATE) 안에서 불린다.
     */
    private LapResult ownLap(UUID me, UUID raceId, RaceRow race, UUID id, String lapKey, BigDecimal lap, Instant now, OffsetDateTime at) {
        record Sum(int count, BigDecimal total) {
        }
        Sum done = db.sql("SELECT count(*), coalesce(sum(lap_time), 0) FROM f1_race_laps WHERE race_id=? AND reporter_id=? AND source='SELF' AND verified")
                .params(raceId, me).query((rs, i) -> new Sum(rs.getInt(1), rs.getBigDecimal(2))).single();
        BigDecimal elapsed = BigDecimal.valueOf(Duration.between(race.createdAt().toInstant(), now).toMillis()).movePointLeft(3);
        if (done.count() >= MAX_OWN_LAPS || done.total().add(lap).compareTo(elapsed.add(CLOCK_SLACK)) > 0) {
            log.warn("f1 own lap rejected race={} player={} lap={} sum={} elapsed={} count={}", raceId, me, lap, done.total(), elapsed, done.count());
            return new LapResult(false);
        }
        db.sql("UPDATE f1_race_laps SET verified=true WHERE id=?").param(id).update();
        if (lapKey != null) saveVerifiedBest(me, lapKey, lap, at); // 지워진 랩(valid=false)은 완주 판정에만
        log.info("f1 own lap verified race={} player={} lap={}", raceId, me, lap);
        return new LapResult(true);
    }

    private void saveVerifiedBest(UUID player, String lapKey, BigDecimal lap, OffsetDateTime at) {
        db.sql("""
                INSERT INTO f1_best_laps(player_id, lap_key, lap_time, updated_at, verified) VALUES (?, ?, ?, ?, true)
                ON CONFLICT (player_id, lap_key) DO UPDATE SET lap_time = EXCLUDED.lap_time, updated_at = EXCLUDED.updated_at, verified = true
                WHERE EXCLUDED.lap_time < f1_best_laps.lap_time OR (EXCLUDED.lap_time = f1_best_laps.lap_time AND NOT f1_best_laps.verified)
                """).params(player, lapKey, lap, at).update();
    }

    /** 검증된 최고 랩 순위 (차 · 서킷 키마다). 검증 안 된 기록은 넣지 않는다. */
    public List<RankingEntry> ranking(String lapKey, int size) {
        if (lapKey == null || !F1GrandPrixService.LAP_KEY.matcher(lapKey).matches()) throw invalid("key", "best:<차>:<서킷> 입니다.");
        int limit = Math.max(1, Math.min(size, 50));
        int[] rank = {0};
        return db.sql("""
                SELECT p.nickname, b.lap_time FROM f1_best_laps b JOIN players p ON p.id = b.player_id
                WHERE b.lap_key=? AND b.verified ORDER BY b.lap_time, b.updated_at LIMIT ?
                """).params(lapKey, limit).query((rs, i) -> new RankingEntry(++rank[0], rs.getString(1), rs.getBigDecimal(2))).list();
    }

    private static RacingLeagueException invalid(String field, String message) {
        return RacingLeagueException.invalid(List.of(new FieldError(field, message)));
    }
}
