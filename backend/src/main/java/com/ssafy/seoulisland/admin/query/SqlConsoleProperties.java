package com.ssafy.seoulisland.admin.query;

import java.util.List;
import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 읽기 전용 SQL 창 설정 (app.admin.*, server-scale-and-admin.md F-4).
 *
 * @param sqlConsoleAdmins   SQL 창을 쓸 수 있는 GitLab 아이디 (쉼표). <b>비어 있으면 SQL 창은 꺼짐</b> — 사람이 나중에 채운다
 * @param readonlyDbPassword DB 역할 {@code admin_readonly} 의 비밀번호 (환경 변수 {@code ADMIN_READONLY_DB_PASSWORD}).
 *                           운영 값은 사람이 {@code ALTER ROLE admin_readonly PASSWORD '…'} 로 정하고 같은 값을 넣는다. 비면 꺼짐
 * @param readonlyDbUsername 기본 {@code admin_readonly}
 * @param readonlyDbUrl      비면 {@code spring.datasource.url} 그대로
 */
@ConfigurationProperties(prefix = "app.admin")
public record SqlConsoleProperties(List<String> sqlConsoleAdmins, String readonlyDbPassword, String readonlyDbUsername,
                                   String readonlyDbUrl) {

    public SqlConsoleProperties {
        sqlConsoleAdmins = sqlConsoleAdmins == null ? List.of()
                : sqlConsoleAdmins.stream().filter(u -> u != null && !u.isBlank())
                        .map(u -> u.strip().replaceFirst("^@", "").toLowerCase(Locale.ROOT)).toList();
        readonlyDbUsername = readonlyDbUsername == null || readonlyDbUsername.isBlank() ? "admin_readonly" : readonlyDbUsername.strip();
    }

    public boolean allows(String gitlabUser) {
        return gitlabUser != null && sqlConsoleAdmins.contains(gitlabUser.toLowerCase(Locale.ROOT));
    }

    public boolean configured() {
        return readonlyDbPassword != null && !readonlyDbPassword.isBlank();
    }

    @Override
    public String toString() {
        return "SqlConsoleProperties[admins=" + sqlConsoleAdmins + ", configured=" + configured() + "]";
    }
}
