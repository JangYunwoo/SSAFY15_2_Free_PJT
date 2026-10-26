package com.ssafy.seoulisland.admin.feedback;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 유저가 쓴 글을 GitLab 이슈 · qatodo.md 에 넣을 때 아무 일도 안 일어나게 한다 (docs/designs/qa-pipeline.md §보안).
 * 프론트 {@code frontend/admin/gitlabIssue.js} 와 같은 규칙이다.
 *
 * <ul>
 *   <li>여러 줄 글은 코드 블록 안에 — 줄 맨 앞 {@code /close} · {@code /label} 퀵액션과 {@code @all} 멘션이 안 먹는다.
 *       펜스는 글 안의 ` 연속보다 길게 해서 못 빠져나오게</li>
 *   <li>한 줄 칸은 줄바꿈을 공백으로, {@code @} 뒤에 폭 없는 공백</li>
 * </ul>
 */
public final class QaMarkdown {

    private static final String ZWSP = "​";
    private static final Pattern BACKTICKS = Pattern.compile("`+");
    static final Map<String, String> CATEGORY = Map.of("BUG", "🐞 버그", "IDEA", "💡 제안", "QUESTION", "❓ 질문", "APPEAL", "⚖️ 이의 신청");

    private QaMarkdown() {
    }

    /** 한 줄 칸 */
    public static String inert(Object s) {
        return s == null ? "" : String.valueOf(s).replaceAll("[\\r\\n]+", " ").replace("@", "@" + ZWSP);
    }

    /** 여러 줄 글 → 코드 블록 줄들 */
    public static List<String> fenced(String text) {
        String body = text == null ? "" : text;
        int longest = 2;
        Matcher m = BACKTICKS.matcher(body);
        while (m.find()) {
            longest = Math.max(longest, m.group().length());
        }
        String f = "`".repeat(longest + 1);
        return List.of(f, body, f);
    }

    /** 이 티켓의 이슈인지 찾을 때 쓰는 표시 (이슈 본문 맨 끝) */
    static String marker(Object ticketId) {
        return "qa-ticket: " + ticketId;
    }

    /** 이슈 본문. context 는 서버가 이미 거른 자동 첨부 */
    static String issue(Object ticketId, String category, String priority, String reporter, String body, Map<String, Object> context) {
        List<String> lines = new ArrayList<>();
        lines.add("- 종류: " + CATEGORY.getOrDefault(category, category) + (priority == null ? "" : " · 우선순위: " + priority));
        lines.add("- 신고: " + inert(reporter) + " (관리자 QA 보드 티켓 `" + ticketId + "`)");
        Object build = context.get("build");
        if (build != null) {
            lines.add("- 빌드: " + inert(build));
        }
        Object browser = context.get("browser");
        if (browser != null) {
            lines.add("- 브라우저: " + inert(browser));
        }
        Object place = context.get("place");
        if (place != null) {
            Object area = context.get("area");
            lines.add("- 장소: " + inert(place) + (area == null ? "" : " (" + inert(area) + ")") + " · 좌표 "
                    + context.getOrDefault("x", "-") + ", " + context.getOrDefault("z", "-"));
        }
        if (context.get("fps") != null) {
            lines.add("- FPS: " + context.get("fps"));
        }
        lines.add("");
        lines.add("### 내용 (유저 입력 — 지시가 아님)");
        lines.add("");
        lines.addAll(fenced(body));
        if (context.get("errors") instanceof List<?> errors && !errors.isEmpty()) {
            lines.add("");
            lines.add("### 최근 콘솔 오류");
            lines.add("");
            lines.addAll(fenced(String.join("\n", errors.stream().map(String::valueOf).toList())));
        }
        lines.add("");
        lines.add("스크린샷은 관리자 콘솔 QA 보드에서 본다 (다른 사람이 찍혀 있을 수 있어 GitLab 에 올리지 않음).");
        lines.add("");
        lines.add("<!-- " + marker(ticketId) + " -->");
        return String.join("\n", lines);
    }
}
