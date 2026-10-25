package com.ssafy.seoulisland.admin.session;

import com.ssafy.seoulisland.island.IslandActivity;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PreDestroy;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * 섬 접속 기록 (docs/designs/admin-console.md §1): 누가 · 언제부터 언제까지 · 어디서 시간을 보냈나.
 *
 * <p>{@link IslandActivity} 는 Island 를 잠근 채로 불리므로 여기서는 메모리 큐에 넣기만 한다.
 * 2초마다 큐를 비워 한 트랜잭션으로 쓴다. 큐가 꽉 차거나 쓰기가 실패하면 그 기록은 버리고
 * {@code admin.sessions.dropped} 메트릭만 남긴다 (기록 때문에 게임이 멈추면 안 된다).
 *
 * <p>세션마다 이 프로세스의 {@code instance_id} 를 붙인다. 버려진 "나감" 때문에 열린 채 남은 내 세션은
 * 1분마다 메모리의 실제 접속 목록과 대조해 닫는다 (RECONCILED). 다른(죽은) 프로세스의 세션은
 * 2분 넘게 갱신이 없으면 마지막 갱신 시각으로 닫는다 (SERVER_STOP). 살아 있는 프로세스는 1분마다 갱신한다.
 */
@Component
public class SessionRecorder implements IslandActivity {

    private static final Logger log = LoggerFactory.getLogger(SessionRecorder.class);
    static final int QUEUE_LIMIT = 10_000;
    static final Duration RETENTION = Duration.ofDays(90);

    sealed interface Event permits Start, Move, End {}

    record Start(UUID session, UUID player, UUID guest, String place, Instant at) implements Event {}

    record Move(UUID session, UUID player, String place, Instant at) implements Event {}

    record End(UUID session, String reason, Instant at) implements Event {}

    /** 지금 섬에 있는 접속. 1분 스냅샷과 열린 세션 대조에 쓴다 */
    private static final class Live {
        final UUID session;
        final UUID player;
        final boolean member;
        volatile String place;

        Live(UUID session, UUID player, String place) {
            this.session = session;
            this.player = player;
            this.member = player != null;
            this.place = place;
        }
    }

    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final MeterRegistry meters;
    private final BlockingQueue<Event> queue = new ArrayBlockingQueue<>(QUEUE_LIMIT);
    private final Map<String, Live> live = new ConcurrentHashMap<>();
    private final Object writing = new Object();
    private final UUID instance = UUID.randomUUID();
    private boolean recovered;

    public SessionRecorder(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager, MeterRegistry meters) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
        this.meters = meters;
    }

    // ---------- Island 잠금 안에서 불림: 큐에 넣기만 ----------

    @Override
    public void started(String connection, UUID playerId, UUID guestKey, String place) {
        Live l = new Live(UUID.randomUUID(), playerId, place);
        live.put(connection, l);
        offer(new Start(l.session, playerId, playerId == null ? guestKey : null, place, Instant.now()));
    }

    @Override
    public void moved(String connection, String place) {
        Live l = live.get(connection);
        if (l != null && !place.equals(l.place)) {
            l.place = place;
            offer(new Move(l.session, l.player, place, Instant.now()));
        }
    }

    @Override
    public void ended(String connection, String reason) {
        Live l = live.remove(connection);
        if (l != null) {
            offer(new End(l.session, reason, Instant.now()));
        }
    }

    private void offer(Event e) {
        if (!queue.offer(e)) {
            dropped(1, "queue_full");
        }
    }

    // ---------- 쓰기 (잠금 밖, 스케줄러 스레드) ----------

    @Scheduled(fixedDelay = 2_000, initialDelay = 2_000)
    public void flush() {
        synchronized (writing) {
            recoverOnce();
            List<Event> batch = new ArrayList<>();
            queue.drainTo(batch);
            if (batch.isEmpty()) {
                return;
            }
            try {
                tx.executeWithoutResult(s -> batch.forEach(this::apply));
            } catch (RuntimeException e) {
                dropped(batch.size(), "write_failed");
                log.warn("event=session_record_failed count={} error={}", batch.size(), e.getClass().getSimpleName());
            }
        }
    }

    /** 1분마다: 남은 큐를 쓰고 · 실제 접속과 대조해 고아 세션을 닫고 · 살아 있는 세션 시각을 갱신하고 · 동접 스냅샷 */
    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    public void minute() {
        synchronized (writing) {
            flush();
            try {
                tx.executeWithoutResult(s -> {
                    reconcile();
                    snapshot();
                });
            } catch (RuntimeException e) {
                log.warn("event=session_minute_failed error={}", e.getClass().getSimpleName());
            }
        }
    }

    /** 원본은 90일만 둔다. 스냅샷은 숫자뿐이라 1년. */
    @Scheduled(cron = "0 30 4 * * *", zone = "Asia/Seoul")
    public void purge() {
        Timestamp cut = Timestamp.from(Instant.now().minus(RETENTION));
        int sessions = db.sql("DELETE FROM play_sessions WHERE started_at < ? AND ended_at IS NOT NULL").param(cut).update();
        db.sql("DELETE FROM presence_snapshots WHERE at < ?").param(Timestamp.from(Instant.now().minus(Duration.ofDays(365)))).update();
        log.info("event=session_purge sessions={}", sessions);
    }

    /** 정상 종료: 남은 기록을 쓰고 열린 세션을 지금 시각으로 닫는다. */
    @PreDestroy
    public void shutdown() {
        synchronized (writing) {
            flush();
            try {
                Timestamp now = Timestamp.from(Instant.now());
                tx.executeWithoutResult(s -> {
                    db.sql("UPDATE play_sessions SET ended_at = ?, last_seen_at = ?, end_reason = 'SERVER_STOP' WHERE ended_at IS NULL AND instance_id = ?")
                            .params(now, now, instance).update();
                    closeVisitsOfEndedSessions();
                });
            } catch (RuntimeException e) {
                log.warn("event=session_shutdown_failed error={}", e.getClass().getSimpleName());
            }
            live.clear();
        }
    }

    private void recoverOnce() {
        if (recovered) {
            return;
        }
        try {
            tx.executeWithoutResult(s -> closeStaleOfOthers());
            recovered = true;
        } catch (RuntimeException e) {
            log.warn("event=session_recover_failed error={}", e.getClass().getSimpleName());
        }
    }

    private void apply(Event e) {
        switch (e) {
            case Start s -> {
                Timestamp at = Timestamp.from(s.at());
                db.sql("INSERT INTO play_sessions (id, instance_id, player_id, guest_key, started_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)")
                        .params(s.session(), instance, s.player(), s.guest(), at, at).update();
                visit(s.session(), s.player(), s.place(), at);
            }
            case Move m -> {
                Timestamp at = Timestamp.from(m.at());
                db.sql("UPDATE place_visits SET left_at = ? WHERE session_id = ? AND left_at IS NULL").params(at, m.session()).update();
                // 세션 시작이 버려졌으면 방문도 남기지 않는다
                if (db.sql("SELECT EXISTS(SELECT 1 FROM play_sessions WHERE id = ? AND ended_at IS NULL)").param(m.session())
                        .query(Boolean.class).single()) {
                    visit(m.session(), m.player(), m.place(), at);
                }
            }
            case End n -> {
                Timestamp at = Timestamp.from(n.at());
                db.sql("UPDATE place_visits SET left_at = ? WHERE session_id = ? AND left_at IS NULL").params(at, n.session()).update();
                db.sql("UPDATE play_sessions SET ended_at = ?, last_seen_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL")
                        .params(at, at, n.reason(), n.session()).update();
            }
        }
    }

    private void visit(UUID session, UUID player, String place, Timestamp at) {
        Place p = Place.of(place);
        db.sql("INSERT INTO place_visits (session_id, player_id, place_kind, place_ref, entered_at) VALUES (?, ?, ?, ?, ?)")
                .params(session, player, p.kind(), p.ref(), at).update();
    }

    private void reconcile() {
        String alive = liveSessionIds();
        int closed = db.sql("""
                UPDATE play_sessions SET ended_at = last_seen_at, end_reason = 'RECONCILED'
                 WHERE ended_at IS NULL AND instance_id = ? AND id <> ALL (?::uuid[])
                """).params(instance, alive).update();
        if (closed > 0) {
            closeVisitsOfEndedSessions();
            log.info("event=session_reconciled closed={}", closed);
        }
        db.sql("UPDATE play_sessions SET last_seen_at = now() WHERE ended_at IS NULL AND instance_id = ? AND id = ANY (?::uuid[])")
                .params(instance, alive).update();
        closeStaleOfOthers();
    }

    /** 다른 프로세스(재시작 전 서버)가 남긴 세션: 2분 넘게 갱신이 없으면 마지막 갱신 시각으로 닫는다 */
    private void closeStaleOfOthers() {
        int closed = db.sql("""
                UPDATE play_sessions SET ended_at = last_seen_at, end_reason = 'SERVER_STOP'
                 WHERE ended_at IS NULL AND instance_id <> ? AND last_seen_at < now() - interval '2 minutes'
                """).param(instance).update();
        if (closed > 0) {
            closeVisitsOfEndedSessions();
            log.info("event=session_stale_closed closed={}", closed);
        }
    }

    private void closeVisitsOfEndedSessions() {
        db.sql("""
                UPDATE place_visits v SET left_at = s.ended_at
                  FROM play_sessions s
                 WHERE v.session_id = s.id AND v.left_at IS NULL AND s.ended_at IS NOT NULL
                """).update();
    }

    private void snapshot() {
        int members = 0;
        int guests = 0;
        Map<String, Integer> byPlace = new TreeMap<>();
        for (Live l : live.values()) {
            if (l.member) {
                members++;
            } else {
                guests++;
            }
            byPlace.merge(Place.of(l.place).kind(), 1, Integer::sum);
        }
        db.sql("""
                INSERT INTO presence_snapshots (at, online, members, guests, by_place) VALUES (date_trunc('minute', now()), ?, ?, ?, ?::jsonb)
                ON CONFLICT (at) DO UPDATE SET online = EXCLUDED.online, members = EXCLUDED.members,
                    guests = EXCLUDED.guests, by_place = EXCLUDED.by_place
                """).params(members + guests, members, guests, json.writeValueAsString(byPlace)).update();
    }

    /** Postgres 배열 글자 ({a,b}) — {@code ?::uuid[]} 로 넘긴다 */
    private String liveSessionIds() {
        StringBuilder b = new StringBuilder("{");
        for (Live l : live.values()) {
            if (b.length() > 1) {
                b.append(',');
            }
            b.append(l.session);
        }
        return b.append('}').toString();
    }

    private void dropped(int count, String why) {
        try {
            meters.counter("admin.sessions.dropped", "reason", why).increment(count);
        } catch (RuntimeException ignored) {
            // 메트릭까지 실패해도 게임은 계속한다
        }
    }

    UUID instance() {
        return instance;
    }

    /** 지금 섬에 있는 접속 수 (관리자 대시보드 실시간 값) */
    public int onlineCount() {
        return live.size();
    }

    /** 지금 섬: 회원 · 손님 수와 장소 종류별 사람 수 (대시보드 실시간 값, 섬 잠금 없이 읽는다) */
    public LiveSummary liveSummary() {
        int members = 0;
        int guests = 0;
        Map<String, Integer> byPlace = new TreeMap<>();
        for (Live l : live.values()) {
            if (l.member) {
                members++;
            } else {
                guests++;
            }
            byPlace.merge(Place.of(l.place).kind(), 1, Integer::sum);
        }
        return new LiveSummary(members + guests, members, guests, byPlace);
    }

    public record LiveSummary(int online, int members, int guests, Map<String, Integer> byPlace) {}
}
