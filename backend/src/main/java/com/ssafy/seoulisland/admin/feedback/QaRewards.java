package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 베타 테스터 QA 보상 (docs/designs/qa-pipeline.md §1). QA 보드에서 티켓을 바꾼 뒤 같은 트랜잭션에서 {@link #settle} 을 부른다.
 *
 * <ul>
 *   <li>기본: 받아들인 신고({@link #ACCEPTED}) 한 건에 {@code app.qa.reward.base}</li>
 *   <li>추가: [👍 좋은 신고] 이고 받아들인 상태면 {@code app.qa.reward.bonus}</li>
 *   <li>받는 사람: 베타 테스터 · 버그/제안만 · 관리자 본인 신고와 QA 체크리스트 티켓은 제외 (스스로 주는 보상 막기)</li>
 *   <li>한 번만: business_operations (QA_REWARD, qa:{ticket}:BASE|BONUS). 상태를 되돌렸다 다시 받아들여도 다시 주지 않는다.
 *       이미 준 보상은 회수하지 않는다</li>
 * </ul>
 */
@Component
public class QaRewards {

    static final String OPERATION = "QA_REWARD";
    static final Set<String> ACCEPTED = Set.of("TRIAGED", "IN_PROGRESS", "RESOLVED");
    static final Set<String> CATEGORIES = Set.of("BUG", "IDEA");

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final MailService mail;
    private final AdminGuard admins;
    private final QaRewardProperties props;

    public QaRewards(JdbcClient db, BusinessOperations operations, MailService mail, AdminGuard admins, QaRewardProperties props) {
        this.db = db;
        this.operations = operations;
        this.mail = mail;
        this.admins = admins;
        this.props = props;
    }

    private record Ticket(UUID player, String title, String category, String status, boolean good, String source,
                          boolean betaTester, Integer base, Integer bonus) {}

    /** 줄 보상이 있으면 준다. 이번에 준 코인 {BASE?, BONUS?} */
    @Transactional(propagation = Propagation.MANDATORY)
    public Map<String, Integer> settle(UUID ticketId) {
        Ticket t = db.sql("""
                SELECT t.player_id, t.title, t.category, t.status, t.good, t.context->>'source' AS source, p.beta_tester,
                       t.reward_base_coins, t.reward_bonus_coins
                  FROM feedback_tickets t JOIN players p ON p.id = t.player_id WHERE t.id = ?
                """).param(ticketId)
                .query((rs, i) -> new Ticket(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getBoolean(5), rs.getString(6), rs.getBoolean(7), (Integer) rs.getObject(8), (Integer) rs.getObject(9)))
                .single();
        Map<String, Integer> paid = new LinkedHashMap<>();
        if (!t.betaTester() || !CATEGORIES.contains(t.category()) || !ACCEPTED.contains(t.status())
                || "QA_CHECKLIST".equals(t.source()) || admins.adminPlayerIds().contains(t.player())) {
            return paid;
        }
        if (t.base() == null && props.base() > 0) {
            paid.put("BASE", pay(ticketId, t, "BASE", props.base()));
        }
        if (t.good() && t.bonus() == null && props.bonus() > 0) {
            paid.put("BONUS", pay(ticketId, t, "BONUS", props.bonus()));
        }
        return paid;
    }

    private int pay(UUID ticketId, Ticket t, String tier, int amount) {
        // BusinessOperations 규칙: 받는 사람 행을 먼저 잠근다
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(t.player()).query(UUID.class).single();
        String key = "qa:" + ticketId + ":" + tier;
        var result = operations.execute(t.player(), OPERATION, key, key + ":" + amount, 201, op -> {
            long granted = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, t.player(), CoinReasonType.QA_REWARD, amount);
            long balance = db.sql("""
                    UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now()
                     WHERE id = ? RETURNING coin_balance
                    """).params(granted, t.player()).query(Long.class).single();
            db.sql("""
                    INSERT INTO coin_transactions (id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), t.player(), granted, balance, CoinReasonType.QA_REWARD.name(), ticketId, op).update();
            return Map.of("coins", granted);
        });
        int coins = result.body().path("coins").asInt();
        db.sql("UPDATE feedback_tickets SET " + ("BASE".equals(tier) ? "reward_base_coins" : "reward_bonus_coins") + " = ? WHERE id = ?")
                .params(coins, ticketId).update();
        String title = "BASE".equals(tier) ? "🎁 QA 신고 보상 +" + coins + "코인" : "🌟 좋은 신고 추가 보상 +" + coins + "코인";
        String body = "「" + t.title() + "」 — " + ("BASE".equals(tier)
                ? "신고가 접수돼 보상을 드렸어요. 고마워요!"
                : "재현하기 쉽고 도움이 많이 된 신고라 추가 보상을 드렸어요!");
        mail.send(t.player(), MailService.Kind.TICKET_REPLY, title, body,
                Map.of("type", "QA_REWARD", "ticketId", ticketId, "tier", tier, "coins", coins), "qa-reward:" + ticketId + ":" + tier);
        return coins;
    }
}
