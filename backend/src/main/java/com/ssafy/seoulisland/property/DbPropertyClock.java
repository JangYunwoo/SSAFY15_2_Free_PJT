package com.ssafy.seoulisland.property;

import java.time.Instant;
import java.time.OffsetDateTime;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * DB 트랜잭션 시작 시각. PostgreSQL 의 {@code CURRENT_TIMESTAMP} 는 트랜잭션 안에서 바뀌지 않으므로
 * 한 트랜잭션에서 여러 번 불러도 같은 값이다. 대출 기한({@code now()})과 같은 시계다.
 */
@Component
public class DbPropertyClock implements PropertyClock {
    private final JdbcClient db;

    public DbPropertyClock(JdbcClient db) { this.db = db; }

    @Override
    public Instant now() {
        return db.sql("SELECT CURRENT_TIMESTAMP").query(OffsetDateTime.class).single().toInstant();
    }
}
