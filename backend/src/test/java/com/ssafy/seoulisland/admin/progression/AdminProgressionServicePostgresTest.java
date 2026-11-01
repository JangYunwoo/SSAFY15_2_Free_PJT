package com.ssafy.seoulisland.admin.progression;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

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
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 관리자 성장 지표 · 원장 · 직접 조정 감사 기록 · 시간당 경험치 · 중복 차단 수. */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class AdminProgressionServicePostgresTest {
    @Autowired JdbcClient db;
    @Autowired AdminProgressionService admin;
    @Autowired GameXpService xp;
    @Autowired PlatformTransactionManager manager;

    UUID player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)")
                .params(id, account, "a" + id.toString().substring(0, 7)).update();
        return id;
    }

    void grant(Award a) {
        new TransactionTemplate(manager).execute(s -> xp.grant(a));
    }

    @Test
    void 지표는_시간당_경험치와_중복_차단을_보여준다() {
        UUID me = player();
        String source = UUID.randomUUID().toString();
        long dupBefore = xp.duplicateBlocks();
        Award a = new Award("TEST", source, me, "conductor", Outcome.COMPLETE, 9, null, 10, 60.0);
        grant(a);
        grant(a); // 재전송
        assertThat(xp.duplicateBlocks()).isEqualTo(dupBefore + 1);
        assertThat(db.sql("SELECT seconds FROM game_xp_grants WHERE source_id=?").param(source).query(Double.class).single()).isEqualTo(60.0);

        Map<String, Object> overview = admin.overview(1);
        @SuppressWarnings("unchecked")
        var games = (List<Map<String, Object>>) overview.get("games");
        assertThat(games).anySatisfy(g -> {
            assertThat(g.get("gameId")).isEqualTo("conductor");
            assertThat((Long) g.get("grants")).isPositive();
            assertThat(g.get("xpPerHour")).isNotNull();
        });
        assertThat(admin.fastLevelers(24, 1)).anySatisfy(f -> assertThat(f.get("playerId")).isEqualTo(me));
        assertThat(admin.seasons()).containsKey("seasons");
    }

    @Test
    void 직접_조정은_변경_전후와_사유를_감사_기록에_남긴다() {
        UUID me = player(), operator = player();
        Map<String, Object> up = admin.adjust(operator, me, "garden", 400, "테스트 보정");
        assertThat(up.get("after")).isEqualTo(Map.of("xp", 400, "level", 10));
        Map<String, Object> down = admin.adjust(operator, me, "garden", -1000, "되돌리기");
        assertThat(down.get("before")).isEqualTo(Map.of("xp", 400, "level", 10));
        assertThat(down.get("after")).isEqualTo(Map.of("xp", 0, "level", 1));
        assertThat(db.sql("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='GAME_XP_ADJUST' AND target_id=?")
                .params(operator, me.toString()).query(Integer.class).single()).isEqualTo(2);
        assertThatThrownBy(() -> admin.adjust(operator, me, "garden", 10, " ")).isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class);
        assertThatThrownBy(() -> admin.adjust(operator, me, "nope", 10, "없는 게임")).isInstanceOf(ApiProblem.class);
        @SuppressWarnings("unchecked")
        var ledger = (List<Map<String, Object>>) admin.ledger(me, 10).get("ledger");
        assertThat(ledger).singleElement().satisfies(r -> assertThat(r.get("sourceType")).isEqualTo("ADMIN"));
    }
}
