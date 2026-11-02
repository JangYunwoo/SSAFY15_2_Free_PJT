package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.IntFunction;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.kart.KartRaceDtos.Difficulty;
import com.ssafy.seoulisland.kart.KartRaceDtos.InputMode;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceRequest;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceResponse;
import com.ssafy.seoulisland.support.KartTickets;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 실제 PostgreSQL 에서 동시 중복 요청 수렴 · V38 적용 · 검사 제약을 확인한다. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class KartRacePostgresTest {
    static final int THREADS = 8;

    @Autowired KartRaceService service;
    @Autowired JdbcClient db;

    UUID player;

    @BeforeEach
    void newPlayer() {
        UUID account = UUID.randomUUID();
        db.sql("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        player = UUID.randomUUID();
        db.sql("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 500)")
                .params(player, account, "k" + player.toString().substring(0, 8)).update();
    }

    static KartRaceRequest completed(UUID raceId) {
        return new KartRaceRequest(raceId, null, Difficulty.NORMAL, InputMode.KEYBOARD, 1, new BigDecimal("91.234"),
                new BigDecimal("29.812"), 3, 24, 9, 7, new BigDecimal("1.450"), false);
    }

    long scalar(String sql) {
        return db.sql(sql).param(player).query(Long.class).single();
    }

    List<KartRaceResponse> race(IntFunction<String> keyOf, KartRaceRequest req) throws Exception {
        KartTickets.issue(db, player, req.raceId(), req.trackId(), req.mode().name(), req.finishTime());
        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        CountDownLatch ready = new CountDownLatch(THREADS), go = new CountDownLatch(1);
        try {
            List<Future<KartRaceResponse>> futures = new ArrayList<>();
            for (int i = 0; i < THREADS; i++) {
                String key = keyOf.apply(i);
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    go.await(10, TimeUnit.SECONDS);
                    return service.submit(player, key, req);
                }));
            }
            ready.await(10, TimeUnit.SECONDS);
            go.countDown();
            List<KartRaceResponse> out = new ArrayList<>();
            for (var f : futures) out.add(f.get(60, TimeUnit.SECONDS)); // 예외 없이 모두 성공해야 한다
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    void assertOneSave(List<KartRaceResponse> results) {
        assertThat(results).hasSize(THREADS);
        assertThat(results).filteredOn(r -> !r.replay()).hasSize(1);
        KartRaceResponse first = results.stream().filter(r -> !r.replay()).findFirst().orElseThrow();
        assertThat(results).allSatisfy(r -> assertThat(r.asReplay()).isEqualTo(first.asReplay()));
        long reward = 59; // 시간 보너스만 (13번 정할 것 #10)
        assertThat(first.reward().awardedCoins()).isEqualTo(reward);
        assertThat(scalar("SELECT count(*) FROM kart_races WHERE player_id=?")).isEqualTo(1);
        assertThat(scalar("SELECT count(*) FROM coin_transactions WHERE player_id=?")).isEqualTo(1);
        assertThat(scalar("SELECT coin_balance FROM players WHERE id=?")).isEqualTo(500 + reward);
    }

    @Test
    void 같은_키_동시_중복은_한_번만_저장() throws Exception {
        String key = UUID.randomUUID().toString();
        assertOneSave(race(i -> key, completed(UUID.randomUUID())));
        assertThat(scalar("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='KART_RACE'"))
                .isEqualTo(1);
    }

    @Test
    void 같은_raceId_다른_키_동시_중복도_한_번만_저장() throws Exception {
        assertOneSave(race(i -> "key-" + i + "-" + UUID.randomUUID(), completed(UUID.randomUUID())));
    }

    @Test
    void V38_이_적용되어_있다() {
        assertThat(db.sql("SELECT success FROM flyway_schema_history WHERE version='38'").query(Boolean.class).single())
                .isTrue();
        assertThat(db.sql("SELECT script FROM flyway_schema_history WHERE version='38'").query(String.class).single())
                .isEqualTo("V38__kart_races.sql");
    }

    @Test
    void 검사_제약이_모순된_행을_막는다() {
        UUID op = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status)
                VALUES (?, ?, 'KART_RACE', ?, ?, 'COMMITTED')""")
                .params(op, player, "x", "a".repeat(64)).update();
        // 완주인데 체크포인트 23개
        assertThatThrownBy(() -> db.sql("""
                INSERT INTO kart_races(player_id, race_id, business_operation_id, request_hash, difficulty, input_mode, dnf,
                  finish_rank, finish_time, best_lap_time, completed_laps, checkpoint_count, drift_count, boost_count,
                  offroad_time, awarded_coins, response_json)
                VALUES (?, ?, ?, ?, 'NORMAL', 'HAND', false, 1, 90, 30, 3, 23, 0, 0, 0, 180, '{}')""")
                .params(player, UUID.randomUUID(), op, "a".repeat(64)).update())
                .isInstanceOf(DataIntegrityViolationException.class).hasMessageContaining("ck_kart_race_shape");
        // DNF 인데 보상
        assertThatThrownBy(() -> db.sql("""
                INSERT INTO kart_races(player_id, race_id, business_operation_id, request_hash, difficulty, input_mode, dnf,
                  completed_laps, checkpoint_count, drift_count, boost_count, offroad_time, awarded_coins, response_json)
                VALUES (?, ?, ?, ?, 'NORMAL', 'HAND', true, 0, 4, 0, 0, 0, 10, '{}')""")
                .params(player, UUID.randomUUID(), op, "a".repeat(64)).update())
                .isInstanceOf(DataIntegrityViolationException.class).hasMessageContaining("ck_kart_race_awarded");
    }
}
