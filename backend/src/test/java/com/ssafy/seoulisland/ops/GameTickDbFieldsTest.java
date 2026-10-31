package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import javax.sql.DataSource;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.game.room.RoomHub;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 1번 추가할 일 3 회귀: 게임 tick 풀({@link TickSchedulers#GAME_TICKS})에 올린 {@code @Scheduled} 가
 * DB 를 직접 읽는 서비스이면 안 된다. 블랙잭 · 룰렛 판 진행이 1초마다 DB 를 조회하면서 game-tick-* 에서 돌아
 * {@code event=tick_db_access} 경고가 났다 — 이런 일은 일반 작업 풀(taskScheduler)에서 돌린다.
 *
 * <p>예외: tick 을 {@link RoomHub} 에 맡기는 서비스(카트 · 레이싱)는 결과 저장(DB)을 허브가 {@code room-results} 실행기로
 * 넘기므로 DB 필드가 있어도 된다 (REST 와 결과 저장에서만 씀).
 */
class GameTickDbFieldsTest {

    static final Set<Class<?>> DB_TYPES = Set.of(JdbcClient.class, JdbcTemplate.class, NamedParameterJdbcTemplate.class,
            TransactionTemplate.class, PlatformTransactionManager.class, DataSource.class);

    @Test
    @DisplayName("game-tick 스케줄 메서드가 있는 클래스는 JdbcClient · JdbcTemplate · 트랜잭션 필드를 갖지 않는다")
    void tick_서비스는_DB_필드가_없다() throws Exception {
        ClassPathScanningCandidateComponentProvider scan = new ClassPathScanningCandidateComponentProvider(false);
        scan.addIncludeFilter(new AnnotationTypeFilter(Component.class));
        List<String> tickClasses = new ArrayList<>();
        List<String> offenders = new ArrayList<>();
        for (BeanDefinition bd : scan.findCandidateComponents("com.ssafy.seoulisland")) {
            Class<?> type = Class.forName(bd.getBeanClassName());
            if (!hasGameTick(type)) continue;
            tickClasses.add(type.getSimpleName());
            if (java.util.Arrays.stream(type.getDeclaredFields()).anyMatch(f -> f.getType() == RoomHub.class)) continue;
            for (Field f : type.getDeclaredFields()) {
                if (DB_TYPES.stream().anyMatch(db -> db.isAssignableFrom(f.getType()))) {
                    offenders.add(type.getSimpleName() + "." + f.getName());
                }
            }
        }
        assertThat(tickClasses).as("검사 대상이 실제로 잡혀야 한다").contains("Island", "BattleService", "PokerService");
        assertThat(offenders).as("DB 를 쓰는 주기 작업은 @Scheduled(scheduler = GAME_TICKS) 대신 기본 풀로").isEmpty();
    }

    static boolean hasGameTick(Class<?> type) {
        for (Method m : type.getDeclaredMethods()) {
            Scheduled s = m.getAnnotation(Scheduled.class);
            if (s != null && TickSchedulers.GAME_TICKS.equals(s.scheduler())) return true;
        }
        return false;
    }
}
