package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.identity.auth.SessionAudit;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import com.ssafy.seoulisland.racing.league.RacingRewardService;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * 유저 한 화면의 "바로 조치" 버튼 (docs/designs/server-scale-and-admin.md F-3). 모두 사유 필수 · 감사 로그 한 줄.
 *
 * <ul>
 *   <li>우편 보내기: 폰 메일 한 통 + (선택) 코인 첨부. 첨부는 코인 조정과 같은 원장 · Idempotency-Key</li>
 *   <li>지금 섬에서 내보내기: 안내 후 끊음. 다시 들어오는 건 막지 않는다 (막으려면 이용 정지)</li>
 *   <li>닉네임 초기화: 안전한 기본 이름으로 + 메일 알림. 로그인 세션에 옛 이름이 남아 있어서 세션을 지우고 섬에서 내보낸다</li>
 *   <li>비밀번호 초기화: 로컬 로그인 비밀번호를 {@value #RESET_PASSWORD} 로 + 메일 알림. 세션을 지우고 섬에서 내보낸다</li>
 *   <li>주민 별명 초기화: 이 유저가 주민(NPC)에게 붙인 별명(npc_looks.nickname)을 모두 지운다</li>
 *   <li>베타 테스터 켜기 · 끄기: QA 신고 보상을 받는 계정 (docs/designs/qa-pipeline.md §1)</li>
 *   <li>F1 지급 켜기 · 끄기: 차고에서 고르는 F1 지급 차량을 주거나 거둔다</li>
 * </ul>
 */
@Service
public class AdminActionService {

    private static final Logger log = LoggerFactory.getLogger(AdminActionService.class);
    static final int TITLE_MAX = 40;
    static final int BODY_MAX = 300;
    /** 관리자가 비밀번호를 초기화하면 이 값이 된다 (유저는 마이페이지에서 다시 바꾼다) */
    static final String RESET_PASSWORD = "test1234";

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final AdminAuditLog audit;
    private final MailService mail;
    private final AdminPlayerService players;
    private final ObjectProvider<Island> island;
    private final ApplicationEventPublisher events;
    private final ObjectProvider<FindByIndexNameSessionRepository<? extends Session>> sessions;
    private final RacingRewardService racingRewards;
    private final PasswordEncoder passwordEncoder;
    private final SessionAudit sessionAudit;

    public AdminActionService(JdbcClient db, BusinessOperations operations, AdminAuditLog audit, MailService mail,
                              AdminPlayerService players, ObjectProvider<Island> island, ApplicationEventPublisher events,
                              ObjectProvider<FindByIndexNameSessionRepository<? extends Session>> sessions,
                              RacingRewardService racingRewards, PasswordEncoder passwordEncoder, SessionAudit sessionAudit) {
        this.db = db;
        this.operations = operations;
        this.audit = audit;
        this.mail = mail;
        this.players = players;
        this.island = island;
        this.events = events;
        this.sessions = sessions;
        this.racingRewards = racingRewards;
        this.passwordEncoder = passwordEncoder;
        this.sessionAudit = sessionAudit;
    }

    /** coin: 첨부 냥 (없거나 0 이면 첨부 없음, 음수 불가) */
    public record Mail(String title, String body, Object coin, String reason) {}

    @Transactional
    public Result mail(UUID admin, UUID target, Mail in, String key, String ip) {
        if (in == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "제목 · 내용 · 사유를 넣어 주세요.");
        }
        String title = in.title() == null ? "" : in.title().strip();
        String body = in.body() == null ? "" : in.body().strip();
        String reason = reason(in.reason());
        if (title.isEmpty() || title.length() > TITLE_MAX || body.isEmpty() || body.length() > BODY_MAX) {
            throw new ApiProblem(400, "INVALID_REQUEST", "제목은 1~" + TITLE_MAX + "자, 내용은 1~" + BODY_MAX + "자로 써 주세요.");
        }
        long coin = in.coin() == null ? 0 : AdminPlayerService.parseAmount(in.coin());
        if (coin < 0) {
            throw new ApiProblem(400, "INVALID_AMOUNT", "우편에는 냥을 붙여 보내기만 할 수 있어요. 회수는 냥 지급 · 회수에서 하세요.");
        }
        String request = target + ":" + title + ":" + body + ":" + coin + ":" + reason;
        // 같은 관리자의 같은 키 요청을 줄 세운다 (코인 조정과 같은 방식)
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(admin).query(UUID.class).single();
        return operations.execute(admin, "ADMIN_MAIL", key, request, 201, op -> {
            if (db.sql("SELECT count(*) FROM players WHERE id = ?").param(target).query(Long.class).single() == 0) {
                throw new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요.");
            }
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("type", "ADMIN_MAIL");
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("playerId", target);
            res.put("coin", Long.toString(coin));
            String text = body;
            if (coin > 0) {
                AdminPlayerService.CoinMove move = players.applyCoin(admin, target, coin, op);
                data.put("amount", Long.toString(coin));
                data.put("balance", Long.toString(move.after()));
                text = body + "\n\n🎁 +" + String.format("%,d", coin) + "냥을 넣어 드렸어요.";
                res.put("balanceBefore", Long.toString(move.before()));
                res.put("balanceAfter", Long.toString(move.after()));
                res.put("transactionId", move.transactionId());
            }
            mail.send(target, MailService.Kind.ADMIN_NOTICE, title, text, data, "admin-mail:" + op);
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("title", title);
            payload.put("coin", Long.toString(coin));
            if (coin > 0) {
                payload.put("balanceBefore", res.get("balanceBefore"));
                payload.put("balanceAfter", res.get("balanceAfter"));
            }
            audit.record(new AdminAuditLog.Entry(admin, "MAIL_SEND", "PLAYER", target.toString(), reason, payload, op, ip));
            return res;
        });
    }

    public record Reason(String reason, String message) {}

    public record RenameNickname(String nickname, String reason, String message) {}

    /**
     * 지금 섬에서 내보내기 (Idempotency-Key 는 컨트롤러). 대상 players 행을 잠가 두 관리자가 동시에 눌러도 한 번만 내보낸다.
     * 섬에 없으면 200 {@code changed:false, online:false} — 시도는 감사 로그에 남긴다 (9번 2-c).
     */
    @Transactional
    public Map<String, Object> kick(UUID admin, UUID target, Reason in, String ip) {
        String reason = reason(in == null ? null : in.reason());
        String shown = in == null || in.message() == null || in.message().isBlank() ? null : in.message().strip();
        if (shown != null && shown.length() > 100) {
            throw new ApiProblem(400, "INVALID_REQUEST", "유저에게 보일 말은 100자까지예요.");
        }
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(target).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        Island live = island.getIfAvailable();
        String message = "운영팀이 섬에서 잠깐 내보냈어요" + (shown == null ? "" : " · " + shown) + ". 다시 들어올 수 있어요.";
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("playerId", target);
        if (live == null || live.liveOf(target) == null) {
            audit.record(new AdminAuditLog.Entry(admin, "PLAYER_KICK", "PLAYER", target.toString(), reason,
                    Map.of("message", message, "before", Map.of("online", false), "after", Map.of("online", false),
                            "changed", false), null, ip));
            res.put("changed", false);
            res.put("online", false);
            res.put("kicked", 0);
            return res;
        }
        audit.record(new AdminAuditLog.Entry(admin, "PLAYER_KICK", "PLAYER", target.toString(), reason,
                Map.of("message", message, "before", Map.of("online", true), "after", Map.of("online", false)), null, ip));
        int n = live.kick(target, message);
        res.put("changed", true);
        res.put("online", true);
        res.put("kicked", n);
        return res;
    }

    /** 닉네임 · 비밀번호를 바꾼 뒤(커밋 후) 세션 정리 · 섬에서 내보내기 */
    public record Renamed(UUID playerId, String message, SessionAudit.Reason sessionReason) {}

    /** 관리자가 지정한 닉네임으로 변경한다. 세션의 옛 이름이 남지 않게 다시 로그인시킨다. */
    @Transactional
    public Map<String, Object> renameNickname(UUID admin, UUID target, RenameNickname in, String ip) {
        if (in == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "새 닉네임과 사유를 넣어 주세요.");
        }
        String after = in.nickname() == null ? "" : in.nickname().strip();
        String reason = reason(in.reason());
        String shown = in.message() == null || in.message().isBlank() ? null : in.message().strip();
        if (after.isEmpty() || after.length() > 8) {
            throw new ApiProblem(400, "INVALID_NICKNAME", "닉네임은 1~8글자로 써 주세요.");
        }
        if (shown != null && shown.length() > 100) {
            throw new ApiProblem(400, "INVALID_REQUEST", "유저에게 보일 말은 100자까지예요.");
        }
        String before = db.sql("SELECT nickname FROM players WHERE id = ? FOR UPDATE").param(target).query(String.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        if (after.equals(before)) {
            AdminAuditLog.noChange();
            return Map.of("playerId", target, "nickname", before, "changed", false);
        }
        boolean taken = db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE nickname = ? AND id <> ?)")
                .params(after, target).query(Boolean.class).single();
        if (taken) {
            throw new ApiProblem(409, "NICKNAME_TAKEN", "이미 쓰고 있는 닉네임이에요.");
        }
        try {
            db.sql("UPDATE players SET nickname = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                    .params(after, target).update();
        } catch (DataIntegrityViolationException e) {
            throw new ApiProblem(409, "NICKNAME_TAKEN", "이미 쓰고 있는 닉네임이에요.");
        }
        mail.send(target, MailService.Kind.ADMIN_NOTICE, "닉네임이 바뀌었어요",
                "운영팀에서 닉네임을 '" + after + "' 으로 바꿨어요" + (shown == null ? "." : " · " + shown),
                Map.of("type", "ADMIN_NICKNAME_CHANGE", "nickname", after), null);
        audit.record(new AdminAuditLog.Entry(admin, "ADMIN_NICKNAME_CHANGE", "PLAYER", target.toString(), reason,
                Map.of("before", before, "after", after), null, ip));
        events.publishEvent(new Renamed(target, "닉네임이 '" + after + "' 으로 바뀌었어요. 다시 로그인해 주세요.",
                SessionAudit.Reason.ADMIN_NICKNAME_CHANGE));
        return Map.of("playerId", target, "nickname", after, "before", before, "changed", true);
    }

    /** 닉네임 초기화: "주민" + 플레이어 id 앞자리. 겹치면 자리를 늘린다 */
    @Transactional
    public Map<String, Object> resetNickname(UUID admin, UUID target, Reason in, String ip) {
        String reason = reason(in == null ? null : in.reason());
        String before = db.sql("SELECT nickname FROM players WHERE id = ? FOR UPDATE").param(target).query(String.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        String hex = target.toString().replace("-", "");
        String after = null;
        for (int len = 6; len <= 16 && after == null; len += 2) {
            String candidate = "주민" + hex.substring(0, len);
            if (candidate.equals(before)) {
                AdminAuditLog.noChange();
                return Map.of("playerId", target, "nickname", before, "changed", false);
            }
            boolean taken = db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE nickname = ?)").param(candidate)
                    .query(Boolean.class).single();
            if (!taken) {
                after = candidate;
            }
        }
        if (after == null) {
            throw new ApiProblem(409, "NICKNAME_TAKEN", "기본 닉네임을 만들지 못했어요. 다시 해 주세요.");
        }
        db.sql("UPDATE players SET nickname = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                .params(after, target).update();
        String shown = in == null || in.message() == null || in.message().isBlank() ? null : in.message().strip();
        mail.send(target, MailService.Kind.ADMIN_NOTICE, "닉네임이 바뀌었어요",
                "운영 정책에 맞지 않아 닉네임을 '" + after + "' 으로 바꿨어요" + (shown == null ? "." : " · " + shown),
                Map.of("type", "NICKNAME_RESET", "nickname", after), null);
        audit.record(new AdminAuditLog.Entry(admin, "NICKNAME_RESET", "PLAYER", target.toString(), reason,
                Map.of("before", before, "after", after), null, ip));
        events.publishEvent(new Renamed(target, "닉네임이 '" + after + "' 으로 바뀌었어요. 다시 로그인해 주세요.",
                SessionAudit.Reason.ADMIN_NICKNAME_RESET));
        return Map.of("playerId", target, "nickname", after, "before", before, "changed", true);
    }

    /** 비밀번호 초기화: 로컬(아이디 · 비밀번호) 로그인만. GitLab 로그인만 쓰는 계정은 409 NO_LOCAL_LOGIN */
    @Transactional
    public Map<String, Object> resetPassword(UUID admin, UUID target, Reason in, String ip) {
        String reason = reason(in == null ? null : in.reason());
        UUID account = db.sql("SELECT account_id FROM players WHERE id = ?").param(target).query(UUID.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        int updated = db.sql("UPDATE auth_identities SET password_hash = ? WHERE account_id = ? AND provider = 'LOCAL'")
                .params(passwordEncoder.encode(RESET_PASSWORD), account).update();
        if (updated == 0) {
            throw new ApiProblem(409, "NO_LOCAL_LOGIN", "아이디 · 비밀번호로 로그인하는 계정이 아니에요.");
        }
        String shown = in == null || in.message() == null || in.message().isBlank() ? null : in.message().strip();
        mail.send(target, MailService.Kind.ADMIN_NOTICE, "비밀번호가 초기화됐어요",
                "운영팀에서 비밀번호를 초기화했어요. 임시 비밀번호로 로그인한 뒤 마이페이지에서 비밀번호를 다시 설정해 주세요."
                        + (shown == null ? "" : " · " + shown),
                Map.of("type", "PASSWORD_RESET"), null);
        audit.record(new AdminAuditLog.Entry(admin, "PASSWORD_RESET", "PLAYER", target.toString(), reason,
                Map.of(), null, ip));
        events.publishEvent(new Renamed(target, "비밀번호가 초기화됐어요. 다시 로그인해 주세요.",
                SessionAudit.Reason.ADMIN_PASSWORD_RESET));
        return Map.of("playerId", target, "reset", true);
    }

    /** 로그인 세션 안의 이름(PlayerPrincipal)은 바뀌지 않으므로 세션을 지워 다시 로그인하게 한다 */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onRenamed(Renamed e) {
        try {
            FindByIndexNameSessionRepository<? extends Session> repo = sessions.getIfAvailable();
            if (repo != null) {
                for (String id : repo.findByPrincipalName(e.playerId().toString()).keySet()) {
                    sessionAudit.terminate(id, e.playerId(), e.sessionReason(), () -> repo.deleteById(id));
                }
            }
        } catch (RuntimeException ex) {
            log.warn("event=rename_session_delete_failed player={} error={}", e.playerId(), ex.getClass().getSimpleName());
        }
        Island live = island.getIfAvailable();
        if (live != null) {
            live.kick(e.playerId(), e.message());
        }
    }

    /** 이 유저가 주민에게 붙인 별명을 모두 지운다 (그 유저 화면에서만 보이는 이름) */
    @Transactional
    public Map<String, Object> resetNpcNicknames(UUID admin, UUID target, Reason in, String ip) {
        String reason = reason(in == null ? null : in.reason());
        if (db.sql("SELECT count(*) FROM players WHERE id = ?").param(target).query(Long.class).single() == 0) {
            throw new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요.");
        }
        var cleared = db.sql("""
                UPDATE npc_looks SET nickname = NULL, updated_at = now() WHERE player_id = ? AND nickname IS NOT NULL
                RETURNING npc_code
                """).param(target).query(String.class).list();
        audit.record(new AdminAuditLog.Entry(admin, "NPC_NICKNAMES_RESET", "PLAYER", target.toString(), reason,
                Map.of("npcs", cleared), null, ip));
        return Map.of("playerId", target, "cleared", cleared.size());
    }

    public record BetaTester(Boolean betaTester, String reason) {}

    /** 베타 테스터 켜기 · 끄기. 끄더라도 이미 받은 보상은 그대로 */
    @Transactional
    public Map<String, Object> setBetaTester(UUID admin, UUID target, BetaTester in, String ip) {
        if (in == null || in.betaTester() == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "betaTester 를 true · false 로 넣어 주세요.");
        }
        String reason = reason(in.reason());
        Boolean before = db.sql("SELECT beta_tester FROM players WHERE id = ? FOR UPDATE").param(target).query(Boolean.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        db.sql("UPDATE players SET beta_tester = ?, updated_at = now() WHERE id = ?").params(in.betaTester(), target).update();
        audit.record(new AdminAuditLog.Entry(admin, "BETA_TESTER_SET", "PLAYER", target.toString(), reason,
                Map.of("before", before, "after", in.betaTester()), null, ip));
        return Map.of("playerId", target, "betaTester", in.betaTester());
    }

    public record F1Vehicle(Boolean f1, String reason) {}

    /** F1 지급 켜기 · 끄기: 켜면 운영자 F1 한 대를 차고에, 끄면 F1 지급 차량을 모두 거둔다 */
    @Transactional
    public Map<String, Object> setF1(UUID admin, UUID target, F1Vehicle in, String ip) {
        if (in == null || in.f1() == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "f1 을 true · false 로 넣어 주세요.");
        }
        String reason = reason(in.reason());
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(target).query(UUID.class)
                .optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "플레이어를 찾을 수 없어요."));
        boolean before = racingRewards.hasF1(target);
        int changed = in.f1() ? (racingRewards.grantOperatorF1(target) ? 1 : 0) : racingRewards.revokeF1(target);
        audit.record(new AdminAuditLog.Entry(admin, "F1_VEHICLE_SET", "PLAYER", target.toString(), reason,
                Map.of("before", before, "after", in.f1(), "changed", changed), null, ip));
        return Map.of("playerId", target, "f1", in.f1(), "changed", changed);
    }

    private static String reason(String reason) {
        return AdminReason.require(reason);
    }
}
