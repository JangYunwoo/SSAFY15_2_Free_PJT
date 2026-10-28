package com.ssafy.seoulisland.lottery;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HexFormat;
import java.util.List;
import java.util.TreeSet;

/**
 * 동글스울 로또 규칙 (v1). 숫자를 바꾸려면 여기와 V19 의 ck_lottery_ticket_numbers 를 같이 고친다.
 *
 * <ul>
 *   <li>1~20 중 서로 다른 4개를 고른다. 한 장 100냥, 한 회차에 한 사람 5장까지.</li>
 *   <li>판매금의 20% 는 은행 몫(아무에게도 지급하지 않음 = 냥이 줄어드는 곳).</li>
 *   <li>1등(4개) 40% + 이월금, 2등(3개) 25%, 3등(2개) 15%. 같은 등수끼리 똑같이 나누고 1냥 아래는 버림.</li>
 *   <li>당첨자가 없는 등수의 몫과 나누고 남은 자투리는 다음 회차 1등 이월금이 된다.</li>
 * </ul>
 *
 * 그래서 언제나 {@code 판매금 + 이월금 = 은행 몫 + 지급한 당첨금 + 다음 회차 이월금} 이다.
 */
public final class LotteryRules {
    public static final int PICK = 4;
    public static final int MAX_NUMBER = 20;
    public static final long TICKET_PRICE = 100;
    public static final int MAX_TICKETS_PER_ROUND = 5;

    /** 판매금에서 떼는 비율 (만분율). 합이 10000 이어야 한다. */
    public static final int BANK_BPS = 2000;
    public static final int FIRST_BPS = 4000;
    public static final int SECOND_BPS = 2500;
    public static final int THIRD_BPS = 1500;

    private LotteryRules() {}

    /** 등수: 1등 = 4개, 2등 = 3개, 3등 = 2개 맞힘. 그 밖은 0(꽝). */
    public static int rank(int matches) {
        return switch (matches) {
            case 4 -> 1;
            case 3 -> 2;
            case 2 -> 3;
            default -> 0;
        };
    }

    public static int matches(Collection<Integer> ticket, Collection<Integer> winning) {
        int n = 0;
        for (int x : ticket) if (winning.contains(x)) n++;
        return n;
    }

    /** 고른 번호를 확인하고 오름차순으로 돌려준다. 잘못됐으면 null. */
    public static List<Integer> normalize(List<Integer> numbers) {
        if (numbers == null || numbers.size() != PICK) return null;
        var set = new TreeSet<Integer>();
        for (Integer x : numbers) {
            if (x == null || x < 1 || x > MAX_NUMBER || !set.add(x)) return null;
        }
        return List.copyOf(set);
    }

    // --- 공정성: seed → 당첨 번호 ---------------------------------------------

    public static String sha256Hex(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * 공개된 seed 로 누구나 다시 계산할 수 있는 당첨 번호.
     * i = 0, 1, 2 … 마다 SHA-256("seed:i") 앞 8자리(16진수)를 20 으로 나눈 나머지 + 1 을 뽑고, 겹치면 건너뛴다.
     */
    public static List<Integer> winningNumbers(String seed) {
        var set = new TreeSet<Integer>();
        for (int i = 0; set.size() < PICK; i++) {
            long head = Long.parseLong(sha256Hex(seed + ":" + i).substring(0, 8), 16);
            set.add((int) (head % MAX_NUMBER) + 1);
        }
        return List.copyOf(set);
    }

    // --- 당첨금 나누기 -------------------------------------------------------

    public record Tier(int rank, int match, long pool, int winners, long each) {}

    public record Split(long sales, long carryover, long bankCut, List<Tier> tiers, long paid, long leftover) {}

    /** winners[0..2] = 1·2·3등 당첨 표 수. */
    public static Split split(long sales, long carryover, int[] winners) {
        long bank = sales * BANK_BPS / 10_000;
        long[] pools = {
            sales * FIRST_BPS / 10_000 + carryover,
            sales * SECOND_BPS / 10_000,
            sales * THIRD_BPS / 10_000,
        };
        var tiers = new ArrayList<Tier>();
        long paid = 0;
        for (int i = 0; i < 3; i++) {
            long each = winners[i] > 0 ? pools[i] / winners[i] : 0;
            paid += each * winners[i];
            tiers.add(new Tier(i + 1, PICK - i, pools[i], winners[i], each));
        }
        // 비율 버림 자투리 + 당첨자 없는 등수 몫 + 나누고 남은 몫 → 다음 회차 1등
        long leftover = sales + carryover - bank - paid;
        return new Split(sales, carryover, bank, List.copyOf(tiers), paid, leftover);
    }

    // --- 추첨 시각 -----------------------------------------------------------

    /**
     * now 보다 뒤인 가장 가까운 추첨 시각. drawTime(예: 21:00)을 기준으로 roundMinutes 간격.
     * roundMinutes = 1440 이면 매일 drawTime, 10 이면 10분마다(개발용).
     */
    public static Instant nextDrawAfter(Instant now, LocalTime drawTime, ZoneId zone, int roundMinutes) {
        Duration step = Duration.ofMinutes(roundMinutes);
        ZonedDateTime at = now.atZone(zone).toLocalDate().atTime(drawTime).atZone(zone);
        long behind = Duration.between(at.toInstant(), now).toMinutes() / roundMinutes;
        at = at.plus(step.multipliedBy(behind));
        while (!at.toInstant().isAfter(now)) at = at.plus(step);
        while (at.minus(step).toInstant().isAfter(now)) at = at.minus(step);
        return at.toInstant();
    }
}
