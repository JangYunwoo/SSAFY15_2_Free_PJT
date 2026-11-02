package com.ssafy.seoulisland.tutorial;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;
import java.util.concurrent.Executors;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class TutorialServiceTest {
    @Autowired TutorialService service;
    @Autowired JdbcTemplate db;

    @Test void newPlayerStartsAtArrivalAndOnlyMovesForward() {
        UUID player = player();
        var first = service.get(player);
        assertThat(first.status()).isEqualTo("ACTIVE");
        assertThat(first.step()).isEqualTo("ARRIVAL");
        assertThat(first.active()).isTrue();

        assertThat(service.advance(player, "TOUR").step()).isEqualTo("TOUR");
        assertThat(service.advance(player, "TALK").step()).as("뒤로는 안 감").isEqualTo("TOUR");
        assertThatThrownBy(() -> service.advance(player, "DONE")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> service.advance(player, "NOPE")).isInstanceOf(ApiProblem.class);

        var done = service.finish(player, false);
        assertThat(done.status()).isEqualTo("COMPLETED");
        assertThat(done.step()).isEqualTo("DONE");
        assertThat(done.completedAt()).isNotNull();
        // 끝난 뒤에는 건너뛰기 · 단계 저장이 바꾸지 않음 (다시 보기는 서버를 안 바꿈)
        assertThat(service.finish(player, true).status()).isEqualTo("COMPLETED");
        assertThat(service.advance(player, "TALK").step()).isEqualTo("DONE");
    }

    @Test void skipEndsTheTutorialAndDevResetStartsOver() {
        UUID player = player();
        service.advance(player, "TALK");
        var skipped = service.finish(player, true);
        assertThat(skipped.status()).isEqualTo("SKIPPED");
        assertThat(skipped.active()).isFalse();
        var reset = service.reset(player);
        assertThat(reset.status()).isEqualTo("ACTIVE");
        assertThat(reset.step()).isEqualTo("ARRIVAL");
        assertThat(reset.completedAt()).isNull();
    }

    @Test void concurrentFirstReadCreatesOneRow() throws Exception {
        UUID player = player();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> service.get(player));
            var b = pool.submit(() -> service.get(player));
            assertThat(a.get().step()).isEqualTo("ARRIVAL");
            assertThat(b.get().step()).isEqualTo("ARRIVAL");
        }
        assertThat(db.queryForObject("SELECT count(*) FROM player_tutorial WHERE player_id=?", Long.class, player)).isEqualTo(1);
    }

    private UUID player() {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id) VALUES(?)", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)", player, account, "tutor-" + player.toString().substring(0, 8));
        return player;
    }
}
