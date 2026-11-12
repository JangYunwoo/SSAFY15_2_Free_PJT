package com.ssafy.seoulisland.racing.league;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.racing.league.RacingRank.AiEntry;

/**
 * 사람이 달리지 않을 때 에이전트끼리 가상 경주 (화면 경기 없이 결과만).
 *
 * <ul>
 *   <li>{@code app.agents.racing.virtual.interval-ms} 마다 (기본 10분, {@code enabled=false} 로 끔). 메인 작업 서버 한 곳에서만.</li>
 *   <li>사람이 달리는 중이면 그 차례는 건너뜀: 안 낸 레이싱 티켓(최근 {@link #HUMAN_WINDOW}) · 안 끝난 F1 판 · 출발한 멀티 방.</li>
 *   <li>쉬는 에이전트 {@code size} 명(최소 {@link #MIN_FIELD})을 골라, 랭크전 서버 AI 기록표(맵 기준 랩 · 클래스 실력)로 시간을 만들고
 *       레이싱 레벨이 높을수록 앞 기록을 받을 확률이 크게(실력 + 운) 나눠 준다.</li>
 *   <li>결과는 racing_agent_results(VIRTUAL, simulated) — 사람 기록 · 랭킹과 따로, 경험치는 절반 ({@link RacingAgentResults}).</li>
 *   <li>달린 에이전트는 {@code cooldown}(기본 30분) 동안 쉬어 다른 에이전트가 돌아가며 나간다.</li>
 * </ul>
 */
@Component
public class RacingVirtualRaces {
    private static final Logger log = LoggerFactory.getLogger(RacingVirtualRaces.class);
    static final int MIN_FIELD = 3;
    /** 이보다 최근에 받은 안 낸 티켓 · 안 끝난 F1 판 = 사람이 달리는 중 */
    static final Duration HUMAN_WINDOW = Duration.ofMinutes(20);
    /** 레이싱 레벨 1 차이가 순위 점수에 주는 몫 (나머지는 운) */
    static final double SKILL_WEIGHT = 0.15;

    public record Run(boolean ran, String reason, UUID raceId, int agents) {
    }

    private final JdbcClient db;
    private final RacingAgentDrivers drivers;
    private final RacingAgentResults results;
    private final AgentAccounts agents;
    private final RacingLeagueService league;
    private final ObjectProvider<RacingRoomService> rooms;
    private final TransactionTemplate tx;
    private final boolean enabled;
    private final int size;
    private final Duration cooldown;
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    public RacingVirtualRaces(JdbcClient db, RacingAgentDrivers drivers, RacingAgentResults results, AgentAccounts agents, RacingLeagueService league,
            ObjectProvider<RacingRoomService> rooms, PlatformTransactionManager manager,
            @Value("${app.agents.racing.virtual.enabled:true}") boolean enabled,
            @Value("${app.agents.racing.virtual.size:6}") int size,
            @Value("${app.agents.racing.virtual.cooldown:PT30M}") Duration cooldown) {
        this.db = db;
        this.drivers = drivers;
        this.results = results;
        this.agents = agents;
        this.league = league;
        this.rooms = rooms;
        this.tx = new TransactionTemplate(manager);
        this.enabled = enabled;
        this.size = Math.max(MIN_FIELD, Math.min(size, RacingLeagueService.MAX_AI + 1));
        this.cooldown = cooldown;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) {
        this.mainJobGate = gate;
    }

    @Scheduled(fixedDelayString = "${app.agents.racing.virtual.interval-ms:600000}", initialDelayString = "${app.agents.racing.virtual.initial-delay-ms:180000}")
    void tick() {
        if (!enabled) return;
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "racing-virtual", () -> {
            try {
                Run r = runOnce(Instant.now());
                if (r.ran()) log.info("racing virtual race={} agents={}", r.raceId(), r.agents());
            } catch (RuntimeException e) {
                log.warn("racing virtual race failed", e);
            }
        });
    }

    /** 한 차례. now 는 사람 판정 · 쉬는 에이전트 기준 시각. */
    public Run runOnce(Instant now) {
        if (humansRacing(now)) return new Run(false, "humans", null, 0);
        List<Map.Entry<UUID, String>> idle = drivers.idle(now, size * 2);
        List<UUID> seated = new ArrayList<>();
        for (Map.Entry<UUID, String> a : idle) {
            if (seated.size() >= size) break;
            if (drivers.lease(a.getKey(), a.getKey(), now, Duration.ofMinutes(5))) seated.add(a.getKey());
        }
        if (seated.size() < MIN_FIELD) {
            drivers.release(seated, Duration.ZERO);
            return new Run(false, "agents", null, seated.size());
        }
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        String tier = RacingLeagueData.TIERS.get(rnd.nextInt(RacingLeagueData.TIERS.size()));
        String mapId = league.pickRankedMap(tier);
        Ref ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(RacingLeagueService.KST));
        if (ref == null) {
            drivers.release(seated, Duration.ZERO);
            return new Run(false, "map", null, 0);
        }
        int laps = RacingRank.RANKED_LAPS;
        List<AiEntry> times = RacingRank.aiField(tier, ref.aiLap(), ref.aiStart(), laps, seated.size(), rnd.nextLong());
        List<UUID> order = byForm(seated, rnd);
        UUID raceId = UUID.randomUUID();
        tx.executeWithoutResult(status -> {
            for (int i = 0; i < order.size(); i++)
                results.record(new RacingAgentResults.Entry(order.get(i), raceId, RacingAgentResults.VIRTUAL, tier, mapId, laps, i + 1, order.size(), true,
                        times.get(i).time(), true));
            drivers.release(order, cooldown);
        });
        return new Run(true, "ran", raceId, order.size());
    }

    /** 실력(레이싱 레벨) + 운으로 줄 세우기: 앞에서부터 빠른 기록을 받는다. */
    List<UUID> byForm(List<UUID> seated, ThreadLocalRandom rnd) {
        Map<UUID, Double> score = new HashMap<>();
        for (UUID a : seated) {
            int xp = db.sql("SELECT xp FROM racing_xp WHERE player_id=?").param(a).query(Integer.class).optional().orElse(0);
            score.put(a, RacingXpService.level(xp) * SKILL_WEIGHT + rnd.nextDouble());
        }
        List<UUID> out = new ArrayList<>(seated);
        out.sort(Comparator.comparingDouble((UUID a) -> score.get(a)).reversed());
        return out;
    }

    /** 사람이 지금 달리는 중인지: 안 낸 레이싱 티켓 · 안 끝난 F1 판 (최근 HUMAN_WINDOW, 에이전트 계정 제외) · 출발한 멀티 방. */
    boolean humansRacing(Instant now) {
        var since = now.minus(HUMAN_WINDOW).atOffset(ZoneOffset.UTC);
        var until = now.atOffset(ZoneOffset.UTC);
        List<UUID> players = new ArrayList<>(db.sql("""
                SELECT player_id FROM racing_race_tickets WHERE used_at IS NULL AND started_at > ? AND started_at <= ?
                UNION SELECT host_player_id FROM f1_races WHERE ended_at IS NULL AND created_at > ? AND created_at <= ?
                """).params(since, until, since, until).query(UUID.class).list());
        if (!players.isEmpty()) {
            players.removeAll(agents.agentIdsAmong(players));
            if (!players.isEmpty()) return true;
        }
        RacingRoomService service = rooms.getIfAvailable();
        return service != null && service.rooms.values().stream().anyMatch(r -> {
            synchronized (r) {
                return !"waiting".equals(r.phase) && !"finished".equals(r.phase) && !r.racers().isEmpty();
            }
        });
    }
}
