package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * V20261113035806__move_homes_behind_noryangjin: 노량진수산시장 앞 단독주택 4채를 샛강 둑으로 옮기는 데이터 마이그레이션.
 *  옛 자리 그대로인 집만 옮기고 (주인이 그새 옮긴 집 · 새 자리에 다른 집이 선 집은 그대로) · 다시 돌려도 아무것도 안 바뀐다.
 *  운영 집 id 는 테스트 DB 에 없으므로 마이그레이션 글의 id 를 테스트에서 산 집 id 로 바꿔 돌린다.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class NoryangjinHomeMoveMigrationPostgresTest {
    static final String FILE = "db/migration/V20261113035806__move_homes_behind_noryangjin.sql";
    // 마이그레이션 글 속 운영 집 id (순서 = 국밥존스 · 다새 · 타도왕 · まひる)
    static final List<String> PROD_IDS = List.of("7514f16e-5ec6-4cd6-83bf-60646444a530", "04b48057-b122-412d-a993-6698089da3d8",
            "bff38b8b-0f4a-4f2a-8a96-d6b03d1b7250", "28cdd3d8-03da-4937-baab-717c39053c5a");

    @Autowired JdbcClient db;
    @Autowired HomeSiteService homes;
    @Autowired HomeSiteRules rules;

    record Home(UUID player, UUID property) {}

    Home buy() {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, "m" + a.toString().substring(0, 8), 100_000).update();
        UUID property = UUID.fromString(homes.purchase(a, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString());
        return new Home(p, property);
    }

    /** 칸 지도 검사 없이 바로 세움 (운영 섬에 이미 선 집처럼) */
    void put(Home h, double x, double z) {
        var r = rules.spacedRect(x, z, 0);
        db.sql("""
            INSERT INTO home_placements(property_asset_id,x,z,rot,roof_color,wall_color,x0,z0,x1,z1,revision)
            VALUES(?,?,?,0,'pink','cream',?,?,?,?,3)
            """).params(h.property, x, z, r.x0() + 1e-6, r.z0() + 1e-6, r.x1() - 1e-6, r.z1() - 1e-6).update();
    }

    void migrate(List<Home> four) throws Exception {
        String sql = new ClassPathResource(FILE).getContentAsString(StandardCharsets.UTF_8);
        for (int i = 0; i < 4; i++) sql = sql.replace(PROD_IDS.get(i), four.get(i).property.toString());
        db.sql(sql).update();
    }

    Map<String, Object> placed(Home h) {
        return db.sql("SELECT x, z, rot, revision, x0, z1 FROM home_placements WHERE property_asset_id=?").param(h.property).query().singleRow();
    }
    long mails(Home h) {
        return db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND dedupe_key LIKE 'home-move-noryangjin:%'").param(h.player).query(Long.class).single();
    }

    @Test void movesOnlyHomesStillInFrontOfTheMarketAndRunsOnce() throws Exception {
        Home stays = buy(), movedByOwner = buy(), blocked = buy(), notPlaced = buy(), neighbour = buy();
        put(stays, -20, 95);           // 국밥존스 자리 그대로 → (-56, 77)
        put(movedByOwner, -40, 120);   // 다새: 주인이 그새 다른 곳으로 옮김 → 그대로
        put(blocked, -20, 104);        // 타도왕 자리 그대로지만 새 자리 (-62, 69.5) 에 다른 집이 섬 → 그대로
        put(neighbour, -62, 72);
        // まひる 자리(notPlaced)는 섬에 안 놓임 → 아무것도 안 함

        // 옮길 집 안에 손님이 있으면 나올 때 새 문 앞으로
        UUID space = db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(stays.property).query(UUID.class).single();
        Home guest = buy();
        db.sql("INSERT INTO player_space_presence(player_id, space_id, return_position) VALUES(?,?,'{\"x\":-20,\"z\":98.4,\"ry\":0}'::jsonb)")
                .params(guest.player, space).update();

        migrate(List.of(stays, movedByOwner, blocked, notPlaced));

        var s = placed(stays);
        assertThat(((Number) s.get("x")).doubleValue()).isEqualTo(-56.0);
        assertThat(((Number) s.get("z")).doubleValue()).isEqualTo(77.0);
        assertThat(((Number) s.get("rot")).intValue()).isZero();
        assertThat(((Number) s.get("revision")).longValue()).isEqualTo(4);
        var r = rules.spacedRect(-56, 77, 0);
        assertThat(((Number) s.get("x0")).doubleValue()).isCloseTo(r.x0(), org.assertj.core.data.Offset.offset(1e-5));
        assertThat(((Number) s.get("z1")).doubleValue()).isCloseTo(r.z1(), org.assertj.core.data.Offset.offset(1e-5));
        var door = rules.door(-56, 77, 0);
        assertThat(db.sql("SELECT (return_position->>'x') || ',' || (return_position->>'z') FROM player_space_presence WHERE player_id=?")
                .param(guest.player).query(String.class).single()).isEqualTo(fmt(door.retX()) + "," + fmt(door.retZ()));
        assertThat(mails(stays)).isEqualTo(1);

        assertThat(((Number) placed(movedByOwner).get("x")).doubleValue()).isEqualTo(-40.0);
        assertThat(((Number) placed(movedByOwner).get("revision")).longValue()).isEqualTo(3);
        assertThat(((Number) placed(blocked).get("z")).doubleValue()).isEqualTo(104.0);
        assertThat(mails(movedByOwner) + mails(blocked) + mails(notPlaced)).isZero();
        assertThat(db.sql("SELECT count(*) FROM home_placements WHERE property_asset_id=?").param(notPlaced.property).query(Long.class).single()).isZero();

        migrate(List.of(stays, movedByOwner, blocked, notPlaced)); // 다시 돌려도 그대로
        assertThat(((Number) placed(stays).get("revision")).longValue()).isEqualTo(4);
        assertThat(mails(stays)).isEqualTo(1);
    }

    /** 새 자리 넷은 서버 칸 지도 · 서로 간격 규칙을 지킨다 (운영 섬의 다른 집은 마이그레이션 WHERE 가 다시 봄) */
    @Test void newSpotsAreBuildableAndApart() {
        double[][] spots = {{-56, 77}, {-63.5, 77}, {-62, 69.5}, {-66, 62}};
        for (double[] s : spots) assertThat(rules.spotError(s[0], s[1], 0)).as("%s,%s", s[0], s[1]).isNull();
        for (int i = 0; i < spots.length; i++) for (int j = i + 1; j < spots.length; j++) {
            var a = rules.spacedRect(spots[i][0], spots[i][1], 0);
            var b = rules.spacedRect(spots[j][0], spots[j][1], 0);
            boolean overlap = a.x0() < b.x1() - 1e-6 && b.x0() < a.x1() - 1e-6 && a.z0() < b.z1() - 1e-6 && b.z0() < a.z1() - 1e-6;
            assertThat(overlap).as("%d-%d", i, j).isFalse();
        }
    }

    static String fmt(double v) { return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v); }
}
