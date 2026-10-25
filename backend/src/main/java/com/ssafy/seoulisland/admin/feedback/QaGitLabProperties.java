package com.ssafy.seoulisland.admin.feedback;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * QA 티켓 → GitLab 이슈 · 매일 qatodo.md (app.qa.gitlab.*). project · token 이 둘 다 있을 때만 켜진다.
 *
 * <p>토큰은 프로젝트 액세스 토큰 (api 스코프 · Developer: 이슈 쓰기와 {@code todoBranch} 에 커밋). 서버 환경 변수로만 둔다.
 * main 은 보호 브랜치라 이 토큰으로는 바뀌지 않는다.
 *
 * @param baseUrl    GitLab 주소 (기본 https://lab.ssafy.com)
 * @param project    프로젝트 경로 (예: s15-final/S15P31B206) 또는 숫자 id
 * @param token      프로젝트 액세스 토큰
 * @param todoBranch qatodo.md 를 커밋할 브랜치 (기본 qa-todo, 없으면 main 에서 만든다)
 */
@ConfigurationProperties(prefix = "app.qa.gitlab")
public record QaGitLabProperties(String baseUrl, String project, String token, String todoBranch) {

    public QaGitLabProperties {
        baseUrl = blank(baseUrl) ? "https://lab.ssafy.com" : baseUrl.strip().replaceAll("/+$", "");
        project = blank(project) ? null : project.strip();
        token = blank(token) ? null : token.strip();
        todoBranch = blank(todoBranch) ? "qa-todo" : todoBranch.strip();
    }

    public boolean enabled() {
        return project != null && token != null;
    }

    /** 이슈 웹 주소 (프로젝트가 경로일 때만, 숫자 id 면 null) */
    public String issueUrl(int iid) {
        return project != null && project.contains("/") ? baseUrl + "/" + project + "/-/issues/" + iid : null;
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }
}
