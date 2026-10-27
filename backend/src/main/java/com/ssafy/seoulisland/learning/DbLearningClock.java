package com.ssafy.seoulisland.learning;

import java.sql.Timestamp;
import java.time.Instant;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class DbLearningClock implements LearningClock {
    private final JdbcClient db;

    DbLearningClock(JdbcClient db) { this.db = db; }

    @Override
    public Instant now() {
        return db.sql("SELECT clock_timestamp()").query(Timestamp.class).single().toInstant();
    }
}
