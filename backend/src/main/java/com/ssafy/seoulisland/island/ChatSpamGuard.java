package com.ssafy.seoulisland.island;

import java.text.Normalizer;
import java.time.Duration;

/**
 * 도배 막기 (12번 작업 추가할일 2). 메모리 전용 — DB 를 쓰지 않으므로 섬 tick 안에서 불러도 된다 (TickDbGuard).
 *
 * <ul>
 *   <li>같은 말(정규화 후 같음)을 {@code repeatLimit} 번째 연속으로 보내면 그 말은 거절한다.
 *       마지막 같은 말에서 {@code repeatReset} 이 지나면 다시 셀 수 있다.</li>
 *   <li>{@code window} 안에 받아들인 말이 {@code burstLimit} 개를 넘으려 하면 {@code block} 동안 보내기를 막는다.</li>
 * </ul>
 *
 * 원문은 저장하지 않는다 — 정규화한 문자열의 해시만 기억한다. 거절 안내는 보낸 사람에게만 간다.
 * 정책 객체는 불변이고, 사람마다 {@link State} 하나를 가진다 (섬은 Resident, 배틀은 Fighter).
 */
public final class ChatSpamGuard {

    public static final String REPEAT_MESSAGE = "같은 말을 너무 여러 번 보냈어요. 다른 말을 해 주세요.";

    private final int repeatLimit;
    private final int burstLimit;
    private final long windowMs;
    private final long blockMs;
    private final long repeatResetMs;

    public ChatSpamGuard(int repeatLimit, int burstLimit, Duration window, Duration block, Duration repeatReset) {
        if (repeatLimit < 2 || burstLimit < 1 || window.isNegative() || window.isZero() || block.isNegative()
                || repeatReset.isNegative()) {
            throw new IllegalArgumentException("chat spam guard settings out of range");
        }
        this.repeatLimit = repeatLimit;
        this.burstLimit = burstLimit;
        this.windowMs = window.toMillis();
        this.blockMs = block.toMillis();
        this.repeatResetMs = repeatReset.toMillis();
    }

    /** 섬 기본값: 같은 말 3번째 연속 거절, 10초에 6개 넘으면 10초 막기 */
    public static ChatSpamGuard islandDefaults() {
        return new ChatSpamGuard(3, 6, Duration.ofSeconds(10), Duration.ofSeconds(10), Duration.ofSeconds(30));
    }

    /** 배틀 기본값 (급한 팀 연락이라 덜 엄격): 같은 말 5번째 연속 거절, 10초에 10개 */
    public static ChatSpamGuard battleDefaults() {
        return new ChatSpamGuard(5, 10, Duration.ofSeconds(10), Duration.ofSeconds(10), Duration.ofSeconds(30));
    }

    public int repeatLimit() { return repeatLimit; }
    public int burstLimit() { return burstLimit; }

    /** 사람 하나의 최근 기록. 같은 사람의 채팅은 한 번에 하나씩 오지만 안전하게 잠근다. */
    public static final class State {
        private int lastHash;
        private boolean hasLast;
        private int repeat;
        private long lastAt;
        private final long[] recent = new long[64];
        private int recentCount;
        private int recentHead;
        private long blockedUntil;
    }

    /**
     * 이 말을 보내도 되는지. 되면 기록하고 null, 안 되면 보낸 사람에게 보여 줄 안내.
     * 거절한 말은 빈도에 세지 않는다.
     */
    public String check(State s, String text, long now) {
        synchronized (s) {
            if (now < s.blockedUntil) {
                return blockedMessage(s.blockedUntil - now);
            }
            int hash = normalize(text).hashCode();
            boolean same = s.hasLast && s.lastHash == hash && now - s.lastAt < repeatResetMs;
            if (same && s.repeat + 1 >= repeatLimit) {
                return REPEAT_MESSAGE;
            }
            int cap = Math.min(burstLimit, s.recent.length);
            // 창 밖으로 나간 기록 버리기
            while (s.recentCount > 0 && now - s.recent[s.recentHead] >= windowMs) {
                s.recentHead = (s.recentHead + 1) % s.recent.length;
                s.recentCount--;
            }
            if (s.recentCount >= cap) {
                s.blockedUntil = now + blockMs;
                s.recentCount = 0;
                return blockedMessage(blockMs);
            }
            s.recent[(s.recentHead + s.recentCount) % s.recent.length] = now;
            s.recentCount++;
            s.repeat = same ? s.repeat + 1 : 1;
            s.lastHash = hash;
            s.hasLast = true;
            s.lastAt = now;
            return null;
        }
    }

    private static String blockedMessage(long remainingMs) {
        long seconds = Math.max(1, (remainingMs + 999) / 1000);
        return "채팅을 너무 빨리 보냈어요. " + seconds + "초 뒤에 다시 보내 주세요.";
    }

    /** 대소문자 · 전각 · 공백 · 기호 차이를 지운다 ("안녕!!", "안 녕", "ＡＢ" → 같은 말) */
    static String normalize(String text) {
        String n = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFKC).toLowerCase(java.util.Locale.ROOT);
        StringBuilder out = new StringBuilder(n.length());
        n.codePoints().filter(Character::isLetterOrDigit).forEach(out::appendCodePoint);
        return out.isEmpty() ? n.strip() : out.toString();
    }
}
