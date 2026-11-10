package com.ssafy.seoulisland.fishing;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

import jakarta.annotation.PreDestroy;

/**
 * 낚시 실시간 입질 (매크로 방어 2단계 · docs/fishing/macro-defense.md 6장).
 *
 * <ul>
 *   <li>던지기 응답에 입질 시각(biteInMs)을 주지 않는다. 진짜 입질 · 가짜 입질 순간에 서버가 섬 실시간 접속으로
 *       {@code { t:"fish-bite", castId, kind:"nibble"|"bite" }} 를 그 플레이어에게만 보낸다.
 *       실시간 접속이 끊긴 화면은 {@link #signal} 로 "지금까지 일어난 것"만 물어본다 (앞으로 일어날 일은 알려 주지 않음).</li>
 *   <li>처음 당기기({@link #hook})를 서버 시계로 기록한다. 진짜 입질 전(가짜 입질 포함)에 당기면 그 던지기는 달아난 것으로 남고
 *       끌어올릴 수 없다. 끌어올리기는 기록된 당기기 뒤 연타 시간 안에서만 받는다 (FishingMarketService.claim).</li>
 *   <li>서버가 잰 반응 시간(hook_delay_ms)은 속도 감시의 박자 신호에 쓰인다 (FishingPaceGuard).</li>
 * </ul>
 * 신호 내용은 화면에 보이는 것과 같아서 통신을 직접 읽는 프로그램은 구별할 수 있다 — 시간만 재는 매크로 · 자동 클릭을 막는 장치다.
 */
@Component
public class FishingLiveBite {
    private static final Logger LOG = LoggerFactory.getLogger(FishingLiveBite.class);
    /** 이어갈 수 없는 던지기의 화면 문구. 매크로 의심처럼 들리지 않게 연결 문제로만 안내하고, 진짜 사유는 서버 로그에만 남긴다 */
    static final String LOST_MESSAGE = "연결이 끊겨 이번 낚시를 이어갈 수 없어요. 다시 던져 주세요.";

    public static final String SIGNAL = "fish-bite";
    private static final SecureRandom RANDOM = new SecureRandom();
    /** 가짜 입질 하나의 길이 (화면 NIBBLE_SECONDS 와 같은 0.35초) */
    static final int NIBBLE_MS = 350;
    /** 진짜 입질 신호가 화면에 닿기 전에 누른 것으로 볼 여유 (서버 시계 기준, 신호보다 먼저 누를 수는 없다) */
    static final int EARLY_SLACK_MS = 50;
    /** 연타 제한 시간이 끝난 뒤에도 처음 당기기를 받아 주는 여유 (네트워크 지연) */
    static final int LATE_SLACK_MS = 3000;

    private final JdbcClient db;
    private final Island island;
    private final TransactionTemplate tx;
    private volatile boolean enabled;
    private final ScheduledExecutorService timer;
    /** 신호 보내기 (기본: 섬 실시간 접속). 테스트가 바꿔 끼운다 */
    private volatile java.util.function.BiConsumer<UUID, Map<String, Object>> sender;

    public FishingLiveBite(JdbcClient db, Island island, PlatformTransactionManager transactions,
            @Value("${app.fishing.guard.live-bite:true}") boolean enabled) {
        this.db = db;
        this.island = island;
        this.tx = new TransactionTemplate(transactions);
        this.enabled = enabled;
        this.sender = island::sendToPlayer;
        ScheduledThreadPoolExecutor t = new ScheduledThreadPoolExecutor(1, r -> {
            Thread th = new Thread(r, "fishing-live-bite");
            th.setDaemon(true);
            return th;
        });
        t.setRemoveOnCancelPolicy(true);
        this.timer = t;
    }

    @PreDestroy
    void shutdown() {
        timer.shutdownNow();
    }

    public boolean enabled() {
        return enabled;
    }

    void sender(java.util.function.BiConsumer<UUID, Map<String, Object>> next) {
        this.sender = next == null ? island::sendToPlayer : next;
    }

    /** 테스트 · 운영 조정용 */
    void enabled(boolean on) {
        this.enabled = on;
    }

    /**
     * 가짜 입질 시각 (던진 뒤 ms, 오름차순): 0.5초 뒤 ~ 진짜 입질 0.7초 전 사이에 1~3번, 서로 겹치지 않게 (화면 planNibbles 와 같은 규칙).
     * 자리가 모자라면 들어가는 만큼만.
     */
    static List<Integer> planNibbles(long biteMs, java.util.function.DoubleSupplier random) {
        long start = 500, end = biteMs - 700;
        List<Integer> out = new ArrayList<>();
        if (end - start < NIBBLE_MS) return out;
        int want = 1 + Math.min(2, (int) Math.floor(random.getAsDouble() * 3));
        int fits = (int) Math.max(1, (end - start) / (NIBBLE_MS * 2));
        int count = Math.min(want, fits);
        double slot = (end - start) / (double) count;
        for (int i = 0; i < count; i++)
            out.add((int) Math.round(start + slot * i + random.getAsDouble() * Math.max(0, slot - NIBBLE_MS * 2)));
        return out;
    }

    static List<Integer> planNibbles(long biteMs) {
        return planNibbles(biteMs, RANDOM::nextDouble);
    }

    /** 던지기 트랜잭션이 커밋된 뒤 가짜 · 진짜 입질 신호를 그 시각에 보낸다 (롤백되면 보내지 않음) */
    void scheduleSignals(UUID player, UUID castId, List<Integer> nibbles, long biteMs) {
        Runnable plan = () -> {
            for (int at : nibbles) timer.schedule(() -> push(player, castId, "nibble"), at, TimeUnit.MILLISECONDS);
            timer.schedule(() -> push(player, castId, "bite"), biteMs, TimeUnit.MILLISECONDS);
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    plan.run();
                }
            });
        } else plan.run();
    }

    private void push(UUID player, UUID castId, String kind) {
        try {
            sender.accept(player, Map.of("t", SIGNAL, "castId", castId.toString(), "kind", kind));
        } catch (RuntimeException ignored) {
            // 접속이 없거나 끊겨도 화면은 signal 확인 요청으로 따라온다
        }
    }

    /** 실시간 신호를 놓친 화면용: 지금까지 일어난 일만 (진짜 입질이 왔는지 · 지난 가짜 입질 수 · 끝났는지) */
    public Map<String, Object> signal(UUID player, UUID castId) {
        return db.sql("""
                SELECT live_bite, bite_at <= now() AS bitten, status, spooked_at IS NOT NULL AS spooked,
                       COALESCE((SELECT count(*) FROM unnest(nibble_ms) n WHERE cast_at + make_interval(secs => n / 1000.0) <= now()), 0) AS nibbles
                FROM sea_fish_catches WHERE id=? AND player_id=?
                """).params(castId, player).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("castId", castId);
            m.put("live", rs.getBoolean("live_bite"));
            m.put("bite", rs.getBoolean("bitten"));
            m.put("nibbles", rs.getInt("nibbles"));
            m.put("done", !"CASTING".equals(rs.getString("status")) || rs.getBoolean("spooked"));
            return m;
        }).optional().orElseThrow(() -> lost(404, "FISH_CAST_NOT_FOUND", "signal: no cast row", castId));
    }

    private enum Outcome { HOOKED, EARLY, LATE }

    private record HookRow(boolean live, String status, boolean spooked, boolean hooked, boolean latest, Double sinceBiteMs, int windowMs) {}

    /**
     * 처음 당기기 (화면에서 진짜 입질 "!" 뒤 첫 누름, 또는 입질 전에 잘못 누름). 서버 시계로 진짜 입질과 비교한다.
     * 일찍 · 늦게 당긴 기록(달아남)은 커밋한 뒤 409 로 알린다. 이미 당긴 던지기에 다시 오면 같은 성공 응답 (재전송 안전).
     */
    public Map<String, Object> hook(PlayerPrincipal me, UUID castId) {
        Object[] result = tx.execute(status -> {
            UUID player = db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                    .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                    .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
            HookRow row = db.sql("""
                    SELECT c.live_bite, c.status, c.spooked_at IS NOT NULL AS spooked, c.hooked_at IS NOT NULL AS hooked,
                           NOT EXISTS (SELECT 1 FROM sea_fish_catches n WHERE n.player_id=c.player_id AND n.cast_at > c.cast_at) AS latest,
                           EXTRACT(EPOCH FROM now() - c.bite_at) * 1000 AS since_ms, c.grade, s.difficulty
                    FROM sea_fish_catches c JOIN fish_species s ON s.code=c.species_code WHERE c.id=? AND c.player_id=?
                    """).params(castId, player).query((rs, i) -> new HookRow(rs.getBoolean("live_bite"), rs.getString("status"),
                    rs.getBoolean("spooked"), rs.getBoolean("hooked"), rs.getBoolean("latest"),
                    rs.getObject("since_ms") == null ? null : rs.getDouble("since_ms"),
                    FishingRules.hook(rs.getString("grade"), rs.getDouble("difficulty")).windowMs())).optional()
                    .orElseThrow(() -> lost(409, "FISH_CAST_INVALID", "hook: no cast row", castId));
            // 2026-11-10: 낚시는 무조건 잡힌다 — 일찍 · 늦게 당겨도 달아나게 하지 않는다. 처음 당긴 시각만 기록 (관측용)
            if (!"CASTING".equals(row.status())) throw lost(409, "FISH_CAST_INVALID", "hook: status=" + row.status(), castId);
            if (row.hooked()) return new Object[] { Outcome.HOOKED, row.windowMs() };
            db.sql("UPDATE sea_fish_catches SET hooked_at=now(),hook_delay_ms=? WHERE id=?")
                    .params(row.sinceBiteMs() == null ? null : (int) Math.max(0, Math.min(Integer.MAX_VALUE, Math.round(row.sinceBiteMs()))), castId).update();
            return new Object[] { Outcome.HOOKED, row.windowMs() };
        });
        Outcome outcome = (Outcome) result[0];
        if (outcome == Outcome.EARLY)
            throw new ApiProblem(409, "FISH_TOO_EARLY", "너무 일찍 당겼어요! 물고기가 놀라서 달아났어요");
        if (outcome == Outcome.LATE)
            throw new ApiProblem(409, "FISH_TOO_LATE", "물고기가 바늘을 털고 달아났어요. 다시 던져 보세요");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("castId", castId);
        out.put("hooked", true);
        out.put("windowMs", result[1]);
        return out;
    }

    private void spook(UUID castId, String reason) {
        db.sql("UPDATE sea_fish_catches SET spooked_at=now(),spook_reason=? WHERE id=? AND spooked_at IS NULL").params(reason, castId).update();
    }

    /** 내부 사유(code · reason)는 로그에만, 화면에는 LOST_MESSAGE 만 */
    static ApiProblem lost(int status, String code, String reason, UUID castId) {
        LOG.warn("fishing cast rejected code={} reason={} castId={}", code, reason, castId);
        return new ApiProblem(status, code, LOST_MESSAGE);
    }

    static ApiProblem gone() {
        return new ApiProblem(409, "FISH_SPOOKED", "물고기가 이미 달아났어요. 다시 던져 주세요.");
    }
}
