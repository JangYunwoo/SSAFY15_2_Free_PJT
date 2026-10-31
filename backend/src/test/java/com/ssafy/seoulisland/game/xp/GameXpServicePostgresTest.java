package com.ssafy.seoulisland.game.xp;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;
import com.ssafy.seoulisland.game.xp.GameXpService.XpChange;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 게임 경험치 쌓기: 같은 판 한 번 · 짧은 판 · 연속 패배 · 레벨업 이벤트 · 내 진행 읽기. */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class GameXpServicePostgresTest {
    @Autowired JdbcClient db;
    @Autowired GameXpService service;
    @Autowired PlatformTransactionManager manager;
    @Autowired LevelUps levelUps;

    @TestConfiguration
    static class Config {
        @Bean
        LevelUps levelUps() {
            return new LevelUps();
        }
    }

    static class LevelUps {
        final List<GameLevelUpEvent> seen = new ArrayList<>();

        @EventListener
        void on(GameLevelUpEvent e) {
            seen.add(e);
        }
    }

    UUID me;

    @BeforeEach
    void player() {
        UUID account = UUID.randomUUID();
        me = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)").params(me, account, "x" + me.toString().substring(0, 8)).update();
        levelUps.seen.clear();
    }

    XpChange grant(Award a) {
        return new TransactionTemplate(manager).execute(s -> service.grant(a));
    }

    Award award(String game, Outcome outcome, int xp, Integer score, Double seconds) {
        return new Award("TEST", UUID.randomUUID().toString(), me, game, outcome, xp, null, score, seconds);
    }

    @Test
    void 같은_판은_한_번만_쌓인다() {
        Award a = award("fruit", Outcome.COMPLETE, 15, 120, 120.0);
        assertThat(grant(a).gained()).isEqualTo(15);
        XpChange again = grant(a);
        assertThat(again.duplicate()).isTrue();
        assertThat(again.gained()).isZero();
        assertThat(again.xp()).isEqualTo(15);
        var p = service.progress(me, "fruit");
        assertThat(p.xp()).isEqualTo(15);
        assertThat(p.plays()).isEqualTo(1);
        assertThat(p.best()).isEqualTo(120);
        assertThat(p.lastGrant().xp()).isEqualTo(15); // 결과 화면 "이번에 얻은 경험치" 근거
        assertThat(p.lastGrant().outcome()).isEqualTo("COMPLETE");
    }

    @Test
    void 너무_짧은_판과_연속_패배는_경험치가_없다() {
        XpChange quick = grant(award("bug", Outcome.COMPLETE, 15, 10, 3.0));
        assertThat(quick.gained()).isZero();
        assertThat(quick.reason()).isEqualTo("too_short");
        for (int i = 0; i < GameXpService.LOSS_STREAK; i++) assertThat(grant(award("bug", Outcome.LOSS, 2, 0, 20.0)).gained()).isEqualTo(2);
        XpChange streak = grant(award("bug", Outcome.LOSS, 2, 0, 20.0));
        assertThat(streak.gained()).isZero();
        assertThat(streak.reason()).isEqualTo("repeat_loss");
        // 이기거나 끝까지 한 판은 그대로
        assertThat(grant(award("bug", Outcome.COMPLETE, 12, 50, 90.0)).gained()).isEqualTo(12);
        assertThat(service.progress(me, "bug").plays()).isEqualTo(6);
    }

    @Test
    void 레벨이_오르면_칭호_단계와_함께_이벤트가_나간다() {
        XpChange first = grant(award("homerun", Outcome.WIN, 400, 900, null));
        assertThat(first.levelBefore()).isEqualTo(1);
        assertThat(first.level()).isEqualTo(10);
        assertThat(first.tier()).isEqualTo("SILVER");
        assertThat(levelUps.seen).hasSize(1);
        GameLevelUpEvent e = levelUps.seen.getFirst();
        assertThat(e.gameId()).isEqualTo("homerun");
        assertThat(e.milestones()).containsExactly(10);
        var p = service.progress(me, "homerun");
        assertThat(p.wins()).isEqualTo(1);
        assertThat(p.tierLabel()).isEqualTo("실버");
        assertThat(p.nextMilestone().level()).isEqualTo(25);
        assertThat(p.nextMilestone().xpRemaining()).isEqualTo(1860 - 400);
        assertThat(service.progress(me)).anySatisfy(g -> {
            assertThat(g.gameId()).isEqualTo("homerun");
            assertThat(g.level()).isEqualTo(10);
        });
    }

    @Test
    void 짧은_판은_시간당_상한까지만() {
        XpChange quick = grant(award("fruit", Outcome.COMPLETE, 20, 300, 30.0));
        assertThat(quick.gained()).isEqualTo(GameXpService.timeCap(30.0));
        assertThat(quick.reason()).isEqualTo("time_cap");
        XpChange slow = grant(award("fruit", Outcome.COMPLETE, 20, 300, 300.0));
        assertThat(slow.gained()).isEqualTo(20);
        assertThat(slow.reason()).isNull();
    }

    @Test
    void 레벨은_50에서_멈추고_경험치는_남는다() {
        XpChange big = grant(award("stairs", Outcome.COMPLETE, 9000, 10, null));
        assertThat(big.level()).isEqualTo(50);
        assertThat(big.tier()).isEqualTo("DIAMOND");
        var p = service.progress(me, "stairs");
        assertThat(p.xp()).isEqualTo(9000);
        assertThat(p.nextLevelXp()).isNull();
        assertThat(p.nextMilestone()).isNull();
    }

    @Test
    void 기능_플래그를_끄면_새_지급만_멈추고_쌓인_경험치는_그대로() {
        assertThat(grant(award("garden", Outcome.COMPLETE, 10, 50, 120.0)).gained()).isEqualTo(10);
        try {
            service.flags(true, java.util.Set.of("garden"));
            XpChange off = grant(award("garden", Outcome.COMPLETE, 10, 50, 120.0));
            assertThat(off.gained()).isZero();
            assertThat(off.reason()).isEqualTo("disabled");
            assertThat(off.xp()).isEqualTo(10);
            assertThat(grant(award("feed", Outcome.COMPLETE, 7, 50, 120.0)).gained()).isEqualTo(7); // 다른 게임은 그대로
            service.flags(false, java.util.Set.of());
            assertThat(grant(award("feed", Outcome.COMPLETE, 7, 50, 120.0)).reason()).isEqualTo("disabled");
        } finally {
            service.flags(true, java.util.Set.of());
        }
        assertThat(service.progress(me, "garden").xp()).isEqualTo(10);
        assertThat(service.progress(me, "garden").plays()).isEqualTo(1);
    }
}
