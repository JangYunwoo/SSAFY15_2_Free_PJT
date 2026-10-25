package com.ssafy.seoulisland.admin.feedback;

import com.ssafy.seoulisland.ops.logging.LogMasker;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;

/**
 * 버그 신고에 자동으로 붙는 정보(빌드 · 브라우저 · 장소 · 좌표 · FPS · 최근 콘솔 오류)를 서버에서 다시 거른다.
 *
 * <p>클라이언트가 이미 가렸더라도 믿지 않는다: 아는 칸만 남기고, 콘솔 줄은 한 줄 {@value #LINE_MAX}자 ·
 * {@value #LINES_MAX}줄로 자르고, URL 쿼리 문자열 · 토큰/키/비밀/세션 값 · 이메일을 가린다.
 */
public final class FeedbackContext {

    static final int LINE_MAX = 500;
    static final int LINES_MAX = 20;
    private static final int TEXT_MAX = 200;
    private static final String MASK = "***";
    private static final Pattern URL_QUERY = Pattern.compile("(https?://[^\\s?#\"']+)\\?[^\\s#\"']*");
    private static final Pattern SECRET = Pattern.compile(
            "(?i)(\\b[\\w-]*(?:token|key|secret|session|password)[\\w-]*\"?\\s*[=:]\\s*\"?)[^\\s\",;&}]+");
    private static final Pattern EMAIL = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");

    private FeedbackContext() {
    }

    /** 콘솔 한 줄 가리기 (URL 쿼리 · 비밀 값 · 이메일) */
    public static String maskLine(String line) {
        if (line == null) {
            return "";
        }
        String s = URL_QUERY.matcher(line).replaceAll("$1?" + MASK);
        s = SECRET.matcher(s).replaceAll("$1" + MASK);
        s = EMAIL.matcher(s).replaceAll(MASK);
        s = LogMasker.mask(s);
        return s.length() > LINE_MAX ? s.substring(0, LINE_MAX) : s;
    }

    /** 아는 칸만 남긴 안전한 사본 */
    public static Map<String, Object> sanitize(JsonNode in) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (in == null || !in.isObject()) {
            return out;
        }
        text(in, "build", out);
        text(in, "browser", out);
        text(in, "place", out);
        text(in, "area", out);
        text(in, "screen", out);
        number(in, "x", out);
        number(in, "z", out);
        number(in, "fps", out);
        JsonNode errors = in.get("errors");
        if (errors != null && errors.isArray()) {
            List<String> lines = new ArrayList<>();
            // 가장 최근 20줄 (배열 끝이 최근)
            int from = Math.max(0, errors.size() - LINES_MAX);
            for (int i = from; i < errors.size(); i++) {
                JsonNode e = errors.get(i);
                if (e != null && e.isString()) {
                    lines.add(maskLine(e.asString()));
                }
            }
            out.put("errors", lines);
        }
        return out;
    }

    private static void text(JsonNode in, String key, Map<String, Object> out) {
        JsonNode v = in.get(key);
        if (v != null && v.isString()) {
            String s = maskLine(v.asString());
            out.put(key, s.length() > TEXT_MAX ? s.substring(0, TEXT_MAX) : s);
        }
    }

    private static void number(JsonNode in, String key, Map<String, Object> out) {
        JsonNode v = in.get(key);
        if (v != null && v.isNumber() && Double.isFinite(v.asDouble())) {
            out.put(key, Math.round(v.asDouble() * 10) / 10.0);
        }
    }
}
