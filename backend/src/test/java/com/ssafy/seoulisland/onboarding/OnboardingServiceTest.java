package com.ssafy.seoulisland.onboarding;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import java.util.concurrent.Executors;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.onboarding.OnboardingDtos.Status;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Step;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class OnboardingServiceTest {
    @Autowired OnboardingService service;
    @Autowired JdbcTemplate db;

    @Test void newPlayerStartsOnceAndCanSkipAndRestart() {
        UUID player = player();
        assertThat(service.get(player).status()).isEqualTo(Status.NOT_STARTED);
        assertThat(service.start(player).currentStep()).isEqualTo(Step.CREATE_VEHICLE);
        var started = service.start(player).startedAt();
        assertThat(service.skip(player).status()).isEqualTo(Status.SKIPPED);
        assertThat(service.restart(player).status()).isEqualTo(Status.ACTIVE);
        assertThat(service.get(player).startedAt()).isAfterOrEqualTo(started);
    }

    @Test void concurrentFirstReadCreatesOneRow() throws Exception {
        UUID player = player();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> service.get(player));
            var b = pool.submit(() -> service.get(player));
            assertThat(a.get().status()).isEqualTo(Status.NOT_STARTED);
            assertThat(b.get().status()).isEqualTo(Status.NOT_STARTED);
        }
        assertThat(db.queryForObject("SELECT count(*) FROM player_onboarding WHERE player_id=?", Long.class, player)).isEqualTo(1);
    }

    private UUID player() {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id) VALUES(?)", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)", player, account, "onboard-" + player.toString().substring(0,8));
        return player;
    }
}
