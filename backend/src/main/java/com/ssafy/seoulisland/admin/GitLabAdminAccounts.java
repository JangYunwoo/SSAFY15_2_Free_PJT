package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.Locale;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * GitLab 관리자의 내부 계정. 처음 로그인하면 운영자 계정(ADMIN) + 플레이어(닉네임 '운영-아이디')를 만든다.
 * 감사 로그 · 제재 기록의 "누가" 는 이 플레이어로 남는다. 게임 계정과는 따로다.
 */
@Service
public class GitLabAdminAccounts {

    private final JdbcClient db;

    public GitLabAdminAccounts(JdbcClient db) {
        this.db = db;
    }

    @Transactional
    public PlayerPrincipal signIn(String username) {
        String subject = username.toLowerCase(Locale.ROOT);
        var found = db.sql("""
                SELECT a.id AS account_id, p.id AS player_id, p.nickname FROM auth_identities ai
                  JOIN accounts a ON a.id = ai.account_id JOIN players p ON p.account_id = a.id
                 WHERE ai.provider = 'GITLAB' AND ai.provider_subject = ?
                """).param(subject).query((rs, i) -> new PlayerPrincipal(rs.getObject("account_id", UUID.class),
                        rs.getObject("player_id", UUID.class), rs.getString("nickname"))).optional();
        if (found.isPresent()) {
            // 허용 목록에 다시 들어온 사람: 역할을 되돌린다 (상태 SUSPENDED 는 손으로 정한 것이라 건드리지 않음)
            db.sql("UPDATE accounts SET role = 'ADMIN', updated_at = now() WHERE id = ?").param(found.get().accountId()).update();
            db.sql("UPDATE auth_identities SET last_login_at = now() WHERE provider = 'GITLAB' AND provider_subject = ?")
                    .param(subject).update();
            ensureF1(found.get().playerId());
            return found.get();
        }
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.sql("INSERT INTO accounts (id, role, status) VALUES (?, 'ADMIN', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO auth_identities (account_id, provider, provider_subject, last_login_at) VALUES (?, 'GITLAB', ?, now())")
                .params(account, subject).update();
        String nickname = uniqueNickname("운영-" + subject);
        db.sql("INSERT INTO players (id, account_id, nickname) VALUES (?, ?, ?)").params(player, account, nickname).update();
        ensureF1(player);
        return new PlayerPrincipal(account, player, nickname);
    }

    /** ADMIN accounts permanently own the F1 independently of racing rewards. */
    private void ensureF1(UUID playerId) {
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key,
                                                request_hash, status, response_status, response_body_json, completed_at)
                SELECT gen_random_uuid(), ?, 'ADMIN_F1_GRANT', 'admin-f1:racing-f1', repeat('0', 64),
                       'COMMITTED', 200, jsonb_build_object('modelCode', 'racing-f1'), now()
                 WHERE NOT EXISTS (
                       SELECT 1 FROM player_vehicle_models
                        WHERE player_id = ? AND model_code = 'racing-f1'
                 )
                ON CONFLICT(actor_player_id, operation_type, idempotency_key) DO NOTHING
                """).params(playerId, playerId).update();
        db.sql("""
                INSERT INTO player_vehicle_models(player_id, model_code, price_paid, business_operation_id, purchased_at)
                SELECT actor_player_id, 'racing-f1', 0, id, now()
                  FROM business_operations
                 WHERE actor_player_id = ? AND operation_type = 'ADMIN_F1_GRANT'
                   AND idempotency_key = 'admin-f1:racing-f1'
                ON CONFLICT(player_id, model_code) DO NOTHING
                """).param(playerId).update();
    }

    /** 닉네임 20자 · 중복 없음 */
    private String uniqueNickname(String base) {
        String name = base.length() > 20 ? base.substring(0, 20) : base;
        for (int i = 2; db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE nickname = ?)").param(name).query(Boolean.class).single(); i++) {
            String suffix = String.valueOf(i);
            name = base.substring(0, Math.min(base.length(), 20 - suffix.length())) + suffix;
        }
        return name;
    }
}
