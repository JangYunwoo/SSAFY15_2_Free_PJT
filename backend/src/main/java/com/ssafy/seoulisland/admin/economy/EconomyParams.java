package com.ssafy.seoulisland.admin.economy;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 관리자 경제 지표 쿼리 값 검사 (13번 8장). 글자로 받아 서버가 정한 범위 · 목록만 통과시킨다 — 범위 밖 · 숫자 아님 ·
 * 목록에 없는 값은 400 {@code INVALID_REQUEST} (details {@code field}). SQL 에는 검사를 통과한 값만 바인딩으로 들어간다.
 */
public final class EconomyParams {

    public static final int MAX_DAYS = 90;
    public static final int MAX_LIMIT = 500;

    private static final Pattern DIGITS = Pattern.compile("\\d{1,4}");
    private static final Pattern CODE = Pattern.compile("[A-Z_]{1,40}");

    private EconomyParams() {
    }

    /** 1~90일 (빈 값이면 기본) */
    public static int days(String raw, int fallback) {
        return intIn("days", raw, fallback, 1, MAX_DAYS);
    }

    /** 1~500건 (빈 값이면 기본) */
    public static int limit(String raw, int fallback) {
        return intIn("limit", raw, fallback, 1, MAX_LIMIT);
    }

    /** 원장 사유(reason_type) 또는 수입원(IncomeSource) 이름. 빈 값이면 null (전체) */
    public static String source(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String v = raw.strip().toUpperCase(Locale.ROOT);
        if (!CODE.matcher(v).matches() || !sources().contains(v)) {
            throw bad("source", "source 는 원장 사유 또는 수입원 이름이어야 해요.");
        }
        return v;
    }

    /** 이상 거래 규칙 이름. 빈 값이면 null (전체) */
    public static EconomyAnomalyRules.Rule rule(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String v = raw.strip().toUpperCase(Locale.ROOT);
        if (CODE.matcher(v).matches()) {
            for (EconomyAnomalyRules.Rule r : EconomyAnomalyRules.Rule.values()) {
                if (r.name().equals(v)) {
                    return r;
                }
            }
        }
        throw bad("rule", "rule 은 이상 거래 규칙 이름이어야 해요.");
    }

    /** open(확인 안 한 것만, 기본) · all */
    public static boolean openOnly(String raw) {
        if (raw == null || raw.isBlank() || "open".equals(raw.strip())) {
            return true;
        }
        if ("all".equals(raw.strip())) {
            return false;
        }
        throw bad("status", "status 는 open 또는 all 이에요.");
    }

    static Set<String> sources() {
        return Stream.concat(Arrays.stream(CoinReasonType.values()).map(Enum::name),
                Arrays.stream(IncomeSource.values()).map(Enum::name)).collect(Collectors.toSet());
    }

    private static int intIn(String field, String raw, int fallback, int min, int max) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String v = raw.strip();
        if (!DIGITS.matcher(v).matches()) {
            throw bad(field, field + " 는 " + min + "~" + max + " 사이 숫자여야 해요.");
        }
        int n = Integer.parseInt(v);
        if (n < min || n > max) {
            throw bad(field, field + " 는 " + min + "~" + max + " 사이 숫자여야 해요.");
        }
        return n;
    }

    private static ApiV1Exception bad(String field, String message) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, message, "field", field);
    }
}
