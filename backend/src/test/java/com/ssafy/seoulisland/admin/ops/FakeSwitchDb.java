package com.ssafy.seoulisland.admin.ops;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;

/** 테스트: DB 없이 {@link FeatureSwitches} 에 행을 먹인다. {@link #failing} 이면 읽기가 실패한다. 읽은 횟수도 센다. */
public final class FakeSwitchDb {

    record Row(String code, boolean enabled, Instant expiresAt, String message) {}

    final List<Row> rows = new ArrayList<>();
    volatile boolean failing;
    final AtomicInteger reads = new AtomicInteger();
    final JdbcClient db = mock(JdbcClient.class);

    public FakeSwitchDb() {
        JdbcClient.StatementSpec spec = mock(JdbcClient.StatementSpec.class);
        when(db.sql(anyString())).thenReturn(spec);
        doAnswer(inv -> {
            reads.incrementAndGet();
            if (failing) {
                throw new DataAccessResourceFailureException("db down");
            }
            RowCallbackHandler h = inv.getArgument(0);
            for (Row r : List.copyOf(rows)) {
                ResultSet rs = mock(ResultSet.class);
                when(rs.getString("code")).thenReturn(r.code());
                when(rs.getBoolean("enabled")).thenReturn(r.enabled());
                when(rs.getTimestamp("expires_at")).thenReturn(r.expiresAt() == null ? null : Timestamp.from(r.expiresAt()));
                when(rs.getString("message")).thenReturn(r.message());
                h.processRow(rs);
            }
            return null;
        }).when(spec).query(any(RowCallbackHandler.class));
    }

    public FakeSwitchDb off(FeatureSwitch s, String message) {
        rows.removeIf(r -> r.code().equals(s.name()));
        rows.add(new Row(s.name(), false, null, message));
        return this;
    }

    public FakeSwitchDb on(FeatureSwitch s) {
        rows.removeIf(r -> r.code().equals(s.name()));
        return this;
    }

    /** 읽어 둔 스위치 */
    public FeatureSwitches switches() {
        FeatureSwitches f = new FeatureSwitches(db);
        f.refresh();
        return f;
    }
}
