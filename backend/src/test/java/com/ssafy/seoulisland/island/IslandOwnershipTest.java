package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.ops.role.AppRoles;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/**
 * 섬 소유권 (14번 T5 완료 기준): blue · green 두 프로세스가 같은 DB 에 붙어도 섬 주인은 하나.
 * advisory lock 은 DB 세션(커넥션) 단위라, 커넥션을 따로 쥔 두 {@link IslandOwnership} = 두 프로세스와 같다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class IslandOwnershipTest {

    @Autowired
    DataSource dataSource;

    @Autowired
    IslandOwnership springBean;

    final List<IslandOwnership> made = new ArrayList<>();

    IslandOwnership node(String color) {
        IslandOwnership o = new IslandOwnership(true, dataSource, color);
        made.add(o);
        return o;
    }

    @AfterEach
    void releaseAll() {
        made.forEach(IslandOwnership::stop);
    }

    @Test
    @DisplayName("두 프로세스가 번갈아 몇 번을 시도해도 owner 는 정확히 하나")
    void 하나만_owner() {
        IslandOwnership blue = node("blue"), green = node("green");
        for (int i = 0; i < 5; i++) {
            blue.check();
            green.check();
            assertThat(blue.owner() ^ green.owner()).as("정확히 하나 (%d번째)", i).isTrue();
        }
        assertThat(blue.owner()).as("먼저 시도한 쪽").isTrue();
    }

    @Test
    @DisplayName("owner 프로세스가 죽으면(DB 커넥션 끊김) 잃었다고 알리고, 다른 쪽이 다음 시도(1초 주기)에 owner")
    void 강제_종료_넘김() throws Exception {
        IslandOwnership blue = node("blue"), green = node("green");
        AtomicInteger lost = new AtomicInteger();
        blue.onLost(lost::incrementAndGet);
        blue.check();
        green.check();
        assertThat(blue.owner()).isTrue();
        assertThat(green.owner()).isFalse();

        try (Connection admin = dataSource.getConnection();
                PreparedStatement ps = admin.prepareStatement("SELECT pg_terminate_backend(?)")) {
            ps.setInt(1, blue.heldPid());
            ps.execute();
        }
        long deadline = System.currentTimeMillis() + 2_000;
        while (!green.owner() && System.currentTimeMillis() < deadline) {
            green.check();
            Thread.sleep(50);
        }
        assertThat(green.owner()).as("2초 안에 다른 쪽이 owner").isTrue();
        blue.check();
        assertThat(blue.owner()).isFalse();
        assertThat(lost).as("잃음 알림 한 번").hasValue(1);
        blue.check();
        assertThat(blue.owner() ^ green.owner()).isTrue();
    }

    @Test
    @DisplayName("drain: stepDown 은 hello 만 멈추고 잠금은 쥔 채, release 뒤에야 새 색이 잡음 · 놓은 쪽은 다시 안 잡음")
    void drain_넘김_순서() {
        IslandOwnership blue = node("blue"), green = node("green");
        blue.check();
        blue.stepDown();
        assertThat(blue.owner()).isFalse();
        green.check();
        assertThat(green.owner()).as("reconnect 를 보내는 동안엔 아직 못 잡음").isFalse();
        blue.release();
        green.check();
        assertThat(green.owner()).isTrue();
        green.release();
        blue.check();
        assertThat(blue.owner()).as("drain 으로 놓은 프로세스는 다시 잡지 않음").isFalse();
    }

    @Test
    @DisplayName("app.island.owner-lock=false(기본): 잠금 없이 늘 owner — 운영 통합 모드 · 테스트 그대로")
    void 꺼짐_늘_owner() {
        assertThat(springBean.enabled()).isFalse();
        assertThat(springBean.owner()).isTrue();
        IslandOwnership off = new IslandOwnership(false, dataSource, "blue");
        off.check();
        assertThat(off.owner()).isTrue();
        assertThat(off.heldPid()).isZero();
    }

    @Test
    @DisplayName("main 이 아닌 노드(arena · racing)는 섬 잠금을 다투지 않음")
    void main_아님() {
        IslandOwnership arena = node("blue");
        arena.roles(AppRoles.parse("arena"));
        arena.check();
        assertThat(arena.owner()).isFalse();
        IslandOwnership main = node("green");
        main.roles(AppRoles.parse("main"));
        main.check();
        assertThat(main.owner()).isTrue();
    }
}
