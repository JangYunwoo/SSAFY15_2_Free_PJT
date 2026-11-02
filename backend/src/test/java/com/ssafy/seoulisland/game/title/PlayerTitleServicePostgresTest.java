package com.ssafy.seoulisland.game.title;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.racing.league.RacingRewardService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 숙련 칭호: 레벨업 때 한 번 · 늦은 채움 · 대표 칭호 고르기 · 이름표 우선순위 (관리자 &gt; 대표 &gt; 레이싱). */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class PlayerTitleServicePostgresTest {
    @Autowired JdbcClient db;
    @Autowired GameXpService xp;
    @Autowired PlayerTitleService titles;
    @Autowired RacingRewardService racing;
    @Autowired PlatformTransactionManager manager;

    UUID me;
    String nickname;

    @BeforeEach
    void player() {
        UUID account = UUID.randomUUID();
        me = UUID.randomUUID();
        nickname = "t" + me.toString().substring(0, 7);
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)").params(me, account, nickname).update();
    }

    void grant(String game, int amount) {
        new TransactionTemplate(manager).execute(s -> xp.grant(new Award("TEST", UUID.randomUUID().toString(), me, game, Outcome.COMPLETE, amount,
                null, 100, null)));
    }

    int count() {
        return db.sql("SELECT count(*) FROM player_titles WHERE player_id=?").param(me).query(Integer.class).single();
    }

    @Test
    void 칭호_레벨에_닿으면_숙련_칭호를_한_번만_준다() {
        grant("fish", 359);
        assertThat(count()).isZero();
        grant("fish", 1); // Lv 10
        grant("fish", 1);
        var mine = titles.mine(me);
        assertThat(mine.items()).singleElement().satisfies(t -> {
            assertThat(t.code()).isEqualTo("game:fish:10");
            assertThat(t.label()).isEqualTo("한강 낚시꾼");
            assertThat(t.kind()).isEqualTo("PERMANENT");
            assertThat(t.season()).isNull();
        });
        assertThat(mine.games()).singleElement().satisfies(g -> {
            assertThat(g.gameId()).isEqualTo("fish");
            assertThat(g.rank()).isPositive(); // 같은 DB 다른 테스트 주민과 견줌
            assertThat(g.steps()).extracting(PlayerTitleService.MasteryStep::earned).containsExactly(true, false, false);
        });
        assertThat(xp.progress(me, "fish").nextMilestone().title()).isEqualTo("월척 사냥꾼");
        // 한 번에 두 단계를 넘어도 둘 다
        grant("homerun", 1900);
        assertThat(titles.mine(me).items()).extracting(PlayerTitleService.TitleItem::code)
                .contains("game:homerun:10", "game:homerun:25");
        assertThat(count()).isEqualTo(3);
    }

    @Test
    void 칭호_단계_전에_넘긴_레벨은_읽을_때_채운다() {
        db.sql("INSERT INTO player_game_xp(player_id, game_id, xp, plays) VALUES (?, 'kart', 7000, 400)").param(me).update();
        assertThat(titles.mine(me).items()).extracting(PlayerTitleService.TitleItem::label)
                .containsExactlyInAnyOrder("초보 운전자", "코너링 장인", "서킷 마스터");
        assertThat(titles.mine(me).items()).hasSize(3);
    }

    @Test
    void 대표_칭호는_받은_것만_고르고_이름표에_레이싱_칭호보다_먼저_보인다() {
        db.sql("""
                INSERT INTO racing_rewards(player_id, code, kind, label, granted_at)
                VALUES (?, 'test:title', 'title', '시즌 챔피언', now())
                """).param(me).update();
        assertThat(view().title()).isEqualTo("시즌 챔피언");

        assertThatThrownBy(() -> titles.choose(me, "game:fish:10")).isInstanceOf(ApiV1Exception.class);
        grant("fish", 400);
        assertThat(titles.choose(me, "game:fish:10").representative()).isEqualTo("game:fish:10");
        assertThat(view().title()).isEqualTo("한강 낚시꾼");
        assertThat(view().chosen()).isTrue();

        db.sql("INSERT INTO player_custom_titles(player_id, title_text, color) VALUES (?, '운영자', '#ff0000')").param(me).update();
        assertThat(view().title()).isEqualTo("운영자");
        assertThat(view().custom()).isTrue();
        db.sql("DELETE FROM player_custom_titles WHERE player_id=?").param(me).update();

        assertThat(titles.choose(me, null).representative()).isNull();
        assertThat(view().title()).isEqualTo("시즌 챔피언");
    }

    @Test
    void 학습으로_받은_칭호는_다른_칭호를_고른_뒤에도_선택할_수_있다() {
        db.sql("INSERT INTO development_xp_accounts(player_id, total_xp, updated_at) VALUES (?, 500, now())").param(me).update();
        assertThat(titles.mine(me).items()).extracting(PlayerTitleService.TitleItem::label)
                .contains("교육생", "프로젝트 입문자", "주니어 개발자").doesNotContain("시니어 개발자");
        assertThatThrownBy(() -> titles.choose(me, "development:1000")).isInstanceOf(ApiV1Exception.class);
        titles.choose(me, "development:200");
        assertThat(titles.choose(me, "development:500").representative()).isEqualTo("development:500");
        assertThat(view().title()).isEqualTo("주니어 개발자");
        assertThat(titles.mine(me).items()).extracting(PlayerTitleService.TitleItem::label)
                .contains("프로젝트 입문자", "주니어 개발자");
        db.sql("UPDATE development_xp_accounts SET total_xp=2000 WHERE player_id=?").param(me).update();
        var afterProgress = titles.mine(me);
        assertThat(afterProgress.representative()).isEqualTo("development:500");
        assertThat(afterProgress.items()).extracting(PlayerTitleService.TitleItem::label)
                .contains("교육생", "프로젝트 입문자", "주니어 개발자", "시니어 개발자", "동글서울 테크 리더");
        assertThat(view().title()).isEqualTo("주니어 개발자");
    }

    @Test
    void 시즌_칭호는_시즌_번호와_함께_한_번만() {
        assertThat(titles.grantSeason(me, "fish", 3, "season:fish:3:champion", "S3 이번 시즌 월척왕", "#d4a017")).isTrue();
        assertThat(titles.grantSeason(me, "fish", 3, "season:fish:3:champion", "S3 이번 시즌 월척왕", "#d4a017")).isFalse();
        titles.choose(me, "season:fish:3:champion");
        assertThat(view().color()).isEqualTo("#d4a017");
        assertThat(titles.mine(me).items()).singleElement().satisfies(t -> {
            assertThat(t.kind()).isEqualTo("SEASON");
            assertThat(t.season()).isEqualTo(3);
        });
    }

    RacingRewardService.TitleView view() {
        return racing.titles(Instant.now()).stream().filter(t -> t.playerId().equals(me)).findFirst().orElseThrow();
    }
}
