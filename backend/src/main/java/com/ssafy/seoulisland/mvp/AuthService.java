package com.ssafy.seoulisland.mvp;

import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    private final JdbcClient db;
    private final PasswordEncoder passwords;
    private final String dummyHash;

    public AuthService(JdbcClient db, PasswordEncoder passwords) {
        this.db = db;
        this.passwords = passwords;
        this.dummyHash = passwords.encode(UUID.randomUUID().toString());
    }

    @Transactional
    public Map<String, Object> signup(String loginId, String password, String nickname) {
        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(account).update();
        db.sql("INSERT INTO auth_identities(id,account_id,provider,provider_subject,password_hash) VALUES(?,?,'LOCAL',?,?)")
            .params(UUID.randomUUID(), account, loginId, passwords.encode(password)).update();
        db.sql("INSERT INTO players(id,account_id,nickname) VALUES(?,?,?)").params(player, account, nickname).update();
        db.sql("INSERT INTO inventory_stacks(player_id,item_definition_id) SELECT ?,id FROM item_definitions WHERE code='FRUIT'")
            .param(player).update();
        return Map.of("player", Map.of("id", player, "nickname", nickname, "coinBalance", 0));
    }

    @Transactional
    public String authenticate(String loginId, String password) {
        var identity = db.sql("""
            SELECT a.id,a.status,i.id AS identity_id,i.password_hash FROM auth_identities i
            JOIN accounts a ON a.id=i.account_id WHERE i.provider='LOCAL' AND i.provider_subject=?
            """).param(loginId).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional();
        String hash = identity.map(i -> (String)i.get("password_hash")).orElse(dummyHash);
        boolean matches = passwords.matches(password, hash);
        if (identity.isEmpty() || !matches || !"ACTIVE".equals(identity.get().get("status"))) {
            throw new ApiProblem(401, "INVALID_CREDENTIALS", "아이디 또는 비밀번호를 확인해 주세요.");
        }
        db.sql("UPDATE auth_identities SET last_login_at=now() WHERE id=?")
            .param(identity.get().get("identity_id")).update();
        return identity.get().get("id").toString();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> me(UUID account) {
        var p = db.sql("SELECT id,nickname,coin_balance FROM players WHERE account_id=?")
            .param(account).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","계정을 찾을 수 없습니다."));
        return Map.of("accountId",account,"player",Map.of("id",p.get("id"),"nickname",p.get("nickname"),"coinBalance",p.get("coin_balance")));
    }
}
