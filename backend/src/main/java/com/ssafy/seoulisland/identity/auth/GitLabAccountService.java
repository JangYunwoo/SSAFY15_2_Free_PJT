package com.ssafy.seoulisland.identity.auth;

import java.util.Locale;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.story.MainStoryService;

/** GitLab OAuth identity를 일반 게임 계정에 연결한다. OAuth 자체는 ADMIN 권한을 주지 않는다. */
@Service
public class GitLabAccountService {
    private final JdbcClient db;
    private final MainStoryService mainStory;

    public GitLabAccountService(JdbcClient db, MainStoryService mainStory) {
        this.db = db;
        this.mainStory = mainStory;
    }

    @Transactional
    public PlayerPrincipal signIn(String username) {
        String subject = username.toLowerCase(Locale.ROOT);
        String nicknameBase = subject.substring(0, Math.min(subject.length(), 8));
        db.sql("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))")
                .param("game-gitlab:" + nicknameBase).query((rs, i) -> 1).single();
        var found = db.sql("""
                SELECT a.id AS account_id, a.status, p.id AS player_id, p.nickname
                  FROM auth_identities ai
                  JOIN accounts a ON a.id = ai.account_id
                  JOIN players p ON p.account_id = a.id
                 WHERE ai.provider = 'GITLAB' AND ai.provider_subject = ?
                """).param(subject).query((rs, i) -> new Object[] {
                        rs.getObject("account_id", UUID.class), rs.getString("status"),
                        rs.getObject("player_id", UUID.class), rs.getString("nickname")
                }).optional();
        if (found.isPresent()) {
            Object[] row = found.get();
            if (!"ACTIVE".equals(row[1])) {
                throw ApiV1Exception.of(ErrorCode.AUTH_REQUIRED, "이용할 수 없는 계정입니다.");
            }
            db.sql("UPDATE auth_identities SET last_login_at = now() WHERE provider = 'GITLAB' AND provider_subject = ?")
                    .param(subject).update();
            return new PlayerPrincipal((UUID) row[0], (UUID) row[2], (String) row[3]);
        }

        UUID account = UUID.randomUUID();
        UUID player = UUID.randomUUID();
        String nickname = uniqueNickname(subject);
        db.sql("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
        db.sql("INSERT INTO auth_identities (account_id, provider, provider_subject, last_login_at) VALUES (?, 'GITLAB', ?, now())")
                .params(account, subject).update();
        db.sql("INSERT INTO players (id, account_id, nickname) VALUES (?, ?, ?)").params(player, account, nickname).update();
        db.sql("INSERT INTO inventory_stacks(player_id,item_definition_id) SELECT ?,id FROM item_definitions WHERE code='FRUIT' ON CONFLICT DO NOTHING")
                .param(player).update();
        mainStory.enrollNewAccount(player);
        return new PlayerPrincipal(account, player, nickname);
    }

    private String uniqueNickname(String username) {
        String base = username.substring(0, Math.min(username.length(), 8));
        String candidate = base;
        for (int i = 2; db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE nickname = ?)").param(candidate)
                .query(Boolean.class).single(); i++) {
            String suffix = String.valueOf(i);
            candidate = base.substring(0, Math.min(base.length(), 8 - suffix.length())) + suffix;
        }
        return candidate;
    }
}
