package com.ssafy.seoulisland.learning;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.economy.DevelopmentIncomeBonus;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.CustomizationCatalog;

@Service
public class LearningService {
    public record PublicTitle(UUID playerId, String nickname, String title, int developmentXp) {}
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final LearningClock clock;
    private final ObjectProvider<Island> island;
    private final String giftName;

    public LearningService(JdbcClient db, BusinessOperations operations, LearningClock clock, ObjectProvider<Island> island,
                           CustomizationCatalog items) {
        this.db = db; this.operations = operations; this.clock = clock; this.island = island;
        this.giftName = items.item(LearningRules.FIRST_STUDY_GIFT).path("name").asString(); // 없는 아이템이면 시작 때 실패
    }

    @Transactional(readOnly = true)
    public List<PublicTitle> publicTitles() {
        return db.sql("""
                SELECT a.player_id,p.nickname,a.total_xp FROM development_xp_accounts a
                JOIN players p ON p.id=a.player_id ORDER BY a.total_xp DESC,p.nickname
                """).query((rs, i) -> {
                    int xp = rs.getInt(3);
                    return new PublicTitle(rs.getObject(1, UUID.class), rs.getString(2), LearningRules.title(xp), xp);
                }).list();
    }

    @Transactional
    public Map<String, Object> state(UUID player) {
        requirePlayer(player, false);
        Instant now = clock.now();
        completeDue(player, now);
        return view(player, now);
    }

    @Transactional
    public BusinessOperations.Result start(UUID player, int minutes, String key) {
        int baseReward = LearningRules.reward(minutes);
        requirePlayer(player, true);
        String request = "durationMinutes:" + minutes;
        return operations.execute(player, "LEARNING_START", key, request, 201, op -> {
            Instant now = clock.now();
            completeDue(player, now);
            boolean open = db.sql("SELECT EXISTS(SELECT 1 FROM learning_sessions WHERE player_id=? AND status IN ('STARTED','COMPLETED'))")
                    .param(player).query(Boolean.class).single();
            if (open) throw new ApiProblem(409, "LEARNING_ALREADY_OPEN", "진행 중이거나 아직 수령하지 않은 학습이 있어요.");
            Instant completes = now.plus(Duration.ofMinutes(minutes));
            Instant period = LearningRules.periodStart(completes);
            int used = reserved(player, period);
            int reward = Math.min(baseReward, Math.max(0, LearningRules.DAILY_CAP - used));
            if (reward <= 0) throw new ApiProblem(409, "LEARNING_DAILY_CAP", "이 학습이 완료되는 날의 개발 경험치를 모두 예약했어요.",
                    Map.of("dailyCap", LearningRules.DAILY_CAP, "periodStart", period.toString()));
            UUID id = UUID.randomUUID();
            db.sql("""
                    INSERT INTO learning_sessions(id,player_id,duration_minutes,base_xp,reward_xp,reward_period_start,status,started_at,completes_at,start_operation_id)
                    VALUES(?,?,?,?,?,?,'STARTED',?,?,?)
                    """).params(id, player, minutes, baseReward, reward, Timestamp.from(period), Timestamp.from(now), Timestamp.from(completes), op).update();
            return view(player, now);
        });
    }

    @Transactional
    public BusinessOperations.Result claim(UUID player, UUID sessionId, String key) {
        requirePlayer(player, true);
        return operations.execute(player, "LEARNING_CLAIM", key, "session:" + sessionId, 200, op -> {
            Instant now = clock.now();
            var session = db.sql("""
                    SELECT status,reward_xp,completes_at,duration_minutes FROM learning_sessions
                    WHERE id=? AND player_id=? FOR UPDATE
                    """).params(sessionId, player).query((rs, i) -> new Object[] {
                            rs.getString(1), rs.getInt(2), rs.getTimestamp(3).toInstant(), rs.getInt(4)
                    }).optional().orElseThrow(() -> new ApiProblem(404, "LEARNING_SESSION_NOT_FOUND", "학습 기록을 찾을 수 없어요."));
            String status = (String) session[0];
            Instant completes = (Instant) session[2];
            if ("STARTED".equals(status) && now.isBefore(completes))
                throw new ApiProblem(409, "LEARNING_NOT_COMPLETED", "아직 학습이 끝나지 않았어요.", Map.of("completesAt", completes.toString()));
            if ("CLAIMED".equals(status)) throw new ApiProblem(409, "LEARNING_ALREADY_CLAIMED", "이미 경험치를 받았어요.");
            if ("STARTED".equals(status)) {
                db.sql("UPDATE learning_sessions SET status='COMPLETED',completed_at=completes_at WHERE id=?").param(sessionId).update();
            }
            int reward = (Integer) session[1];
            int balance = db.sql("""
                    INSERT INTO development_xp_accounts(player_id,total_xp,updated_at) VALUES(?,?,?)
                    ON CONFLICT(player_id) DO UPDATE SET total_xp=development_xp_accounts.total_xp+EXCLUDED.total_xp,updated_at=EXCLUDED.updated_at
                    RETURNING total_xp
                    """).params(player, reward, Timestamp.from(now)).query(Integer.class).single();
            db.sql("""
                    INSERT INTO development_xp_transactions(id,player_id,session_id,amount,balance_after,business_operation_id,created_at)
                    VALUES(?,?,?,?,?,?,?)
                    """).params(UUID.randomUUID(), player, sessionId, reward, balance, op, Timestamp.from(now)).update();
            db.sql("""
                    UPDATE learning_sessions SET status='CLAIMED',completed_at=completes_at,claimed_at=?,claim_operation_id=? WHERE id=?
                    """).params(Timestamp.from(now), op, sessionId).update();
            // 학습 칭호 단계가 바뀐 경우만 섬에 알림 (모두가 칭호 목록을 다시 받으니 매 수령마다 보내지 않는다)
            String previousTitle = LearningRules.title(balance - reward);
            boolean titleChanged = !previousTitle.equals(LearningRules.title(balance));
            if (titleChanged) {
                island.ifAvailable(i -> i.titlesChanged("development"));
            }
            // 30분 이상 학습을 처음 마치면 싸피 후드 (블루) 한 벌 — 이미 옷장에 있으면 (샀거나 받았으면) 다시 주지 않음
            boolean gifted = (Integer) session[3] >= LearningRules.FIRST_STUDY_GIFT_MINUTES && db.sql("""
                    INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,?,1) ON CONFLICT DO NOTHING
                    """).params(player, LearningRules.FIRST_STUDY_GIFT).update() > 0;
            var response = new LinkedHashMap<String, Object>(view(player, now));
            response.put("claimedXp", reward);
            response.put("claimedSessionId", sessionId);
            if (gifted) response.put("giftItem", Map.of("id", LearningRules.FIRST_STUDY_GIFT, "name", giftName));
            response.put("previousTitle", previousTitle);
            response.put("titleChanged", titleChanged);
            return response;
        });
    }

    private void requirePlayer(UUID player, boolean lock) {
        if (db.sql("SELECT id FROM players WHERE id=?" + (lock ? " FOR UPDATE" : "")).param(player).query(UUID.class).optional().isEmpty())
            throw new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다.");
    }

    private void completeDue(UUID player, Instant now) {
        db.sql("""
                UPDATE learning_sessions SET status='COMPLETED',completed_at=completes_at
                WHERE player_id=? AND status='STARTED' AND completes_at<=?
                """).params(player, Timestamp.from(now)).update();
    }

    private int reserved(UUID player, Instant period) {
        return db.sql("SELECT COALESCE(SUM(reward_xp),0) FROM learning_sessions WHERE player_id=? AND reward_period_start=?")
                .params(player, Timestamp.from(period)).query(Integer.class).single();
    }

    private int xp(UUID player) {
        return db.sql("SELECT COALESCE((SELECT total_xp FROM development_xp_accounts WHERE player_id=?),0)")
                .param(player).query(Integer.class).single();
    }

    private Map<String, Object> view(UUID player, Instant now) {
        int total = xp(player);
        Instant today = LearningRules.periodStart(now);
        var result = new LinkedHashMap<String, Object>();
        result.put("serverNow", now.toString());
        result.put("developmentXp", total);
        result.put("title", LearningRules.title(total));
        result.put("incomeBonusPercent", DevelopmentIncomeBonus.percent(total));
        result.put("nextTitle", LearningRules.nextTitle(total));
        int used = reserved(player, today);
        result.put("daily", Map.of("earnedAndReserved", used, "cap", LearningRules.DAILY_CAP,
                "remaining", Math.max(0, LearningRules.DAILY_CAP - used), "periodStart", today.toString(),
                "resetAt", today.plus(Duration.ofDays(1)).toString()));
        List<Map<String, Object>> options = new ArrayList<>();
        LearningRules.REWARDS.entrySet().stream().sorted(Map.Entry.comparingByKey()).forEach(e ->
                options.add(Map.of("durationMinutes", e.getKey(), "baseXp", e.getValue())));
        result.put("options", options);
        var session = db.sql("""
                SELECT id,duration_minutes,base_xp,reward_xp,reward_period_start,status,started_at,completes_at,completed_at,claimed_at
                FROM learning_sessions WHERE player_id=? AND status IN ('STARTED','COMPLETED') ORDER BY created_at DESC LIMIT 1
                """).param(player).query((rs, i) -> {
                    var row = new LinkedHashMap<String, Object>();
                    row.put("id", rs.getObject("id", UUID.class));
                    row.put("durationMinutes", rs.getInt("duration_minutes"));
                    row.put("baseXp", rs.getInt("base_xp"));
                    row.put("rewardXp", rs.getInt("reward_xp"));
                    row.put("rewardPeriodStart", rs.getTimestamp("reward_period_start").toInstant().toString());
                    row.put("status", rs.getString("status"));
                    row.put("startedAt", rs.getTimestamp("started_at").toInstant().toString());
                    row.put("completesAt", rs.getTimestamp("completes_at").toInstant().toString());
                    var completed = rs.getTimestamp("completed_at");
                    var claimed = rs.getTimestamp("claimed_at");
                    row.put("completedAt", completed == null ? null : completed.toInstant().toString());
                    row.put("claimedAt", claimed == null ? null : claimed.toInstant().toString());
                    row.put("claimable", "COMPLETED".equals(rs.getString("status")));
                    return row;
                }).optional();
        result.put("session", session.orElse(null));
        return result;
    }
}
