package com.ssafy.seoulisland.story;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.ssafy.seoulisland.game.ContentTier;
import com.ssafy.seoulisland.game.GameCatalog;

/**
 * 콘텐츠 등급 ↔ 메인 차수 규칙 (메인스토리.MD "콘텐츠 등급과 메인 스토리 해금 설계"). DB 를 읽지 않는 순수 규칙.
 *
 * <ul>
 *   <li>1차 메인 = 1~2단계 → 끝내면(3단계 진입) C급 전체</li>
 *   <li>2차 메인 = 3~4단계 → 끝내면(5단계 진입) B급 전체</li>
 *   <li>3차 메인 = 5~6단계 → 메인 스토리 완료(COMPLETED) 시 A급 전체</li>
 * </ul>
 * 임무 예외: 지금 진행 중인(ACTIVE) 단계가 요구하는 체험은 그 등급이 잠겨 있어도 들어갈 수 있다.
 * 프런트 {@code src/game/contentTiers.js} 의 표와 같아야 한다.
 */
public final class ContentTiers {
    /** 미니게임 표(GameCatalog) 밖의 콘텐츠 코드 · 멀티 게임 id */
    private static final Map<String, ContentTier> CONTENT = Map.ofEntries(
            Map.entry("FISHING", ContentTier.C),
            Map.entry("FARMING", ContentTier.B),
            Map.entry("CASINO", ContentTier.B),
            Map.entry("soccermulti", ContentTier.B),
            Map.entry("duckboatmulti", ContentTier.B),
            Map.entry("RACING", ContentTier.A),
            Map.entry("COOP_BUILD", ContentTier.A),
            Map.entry("battleroyale", ContentTier.A));

    private ContentTiers() {
    }

    /** 등급이 없는 코드(배달 · 부동산 등 스토리 축 콘텐츠)는 비어 있다. */
    public static Optional<ContentTier> tierOf(String code) {
        if (code == null) return Optional.empty();
        ContentTier tier = CONTENT.get(code);
        if (tier != null) return Optional.of(tier);
        GameCatalog.Game game = GameCatalog.all().get(code);
        return game == null ? Optional.empty() : Optional.ofNullable(game.tier());
    }

    /** 진행 중인 메인 차수 (1~3). 완료한 스토리는 3. */
    public static int currentAct(int chapter, String status) {
        if ("COMPLETED".equals(status)) return 3;
        return chapter <= 2 ? 1 : chapter <= 4 ? 2 : 3;
    }

    /** 그 등급을 여는 차수를 이미 끝냈는가 (일시 정지 상태여도 진행도 기준). */
    public static boolean actCompleted(ContentTier tier, int chapter, String status) {
        if ("COMPLETED".equals(status)) return true;
        return switch (tier) {
            case C -> chapter >= 3;
            case B -> chapter >= 5;
            case A -> false;
        };
    }

    public static Map<ContentTier, Boolean> unlocked(int chapter, String status, boolean everything) {
        Map<ContentTier, Boolean> result = new EnumMap<>(ContentTier.class);
        for (ContentTier tier : ContentTier.values()) result.put(tier, everything || actCompleted(tier, chapter, status));
        return result;
    }

    /**
     * 지금 단계가 요구해서 잠겨 있어도 들어갈 수 있는 콘텐츠 코드 · 게임 id.
     * 진행 중(ACTIVE)일 때만 — 멈춘 스토리의 임무로는 잠긴 콘텐츠를 열지 않는다.
     */
    public static List<String> missionContent(int chapter, String step, String status) {
        if (!"ACTIVE".equals(status) || step == null) return List.of();
        return switch (step) {
            // 1차 메인 2/4: C급 미니게임 아무거나 한 판
            case "TRY_MINIGAME" -> chapter == 2 ? soloGamesOf(ContentTier.C) : List.of();
            // 3/4: 물가 낚시 (낚시 미니게임 포함) → 수산시장 판매
            case "TRY_FISHING" -> chapter == 2 ? List.of("FISHING", "fish") : List.of();
            // 4/4: 정착 지원금(메일) → 부동산에서 텃밭 분양 → 씨앗 · 심기 · 물 · 수확 → 작물 판매
            case "TRY_FARMING" -> chapter == 2 ? List.of("FARMING", "PROPERTY") : List.of();
            // 2차 메인: 면허 → 서버 판정 첫 레이스
            case "GET_DRIVING_LICENSE", "COMPLETE_FIRST_RACE" -> chapter == 3 ? List.of("RACING") : List.of();
            default -> List.of();
        };
    }

    /** 등급이 열렸거나 지금 임무가 요구하면 true. 등급 없는 코드는 항상 true. */
    public static boolean playable(String code, int chapter, String step, String status, boolean everything) {
        Optional<ContentTier> tier = tierOf(code);
        if (tier.isEmpty() || everything || actCompleted(tier.get(), chapter, status)) return true;
        return missionContent(chapter, step, status).contains(code);
    }

    private static List<String> soloGamesOf(ContentTier tier) {
        List<String> ids = new ArrayList<>();
        GameCatalog.all().values().forEach(game -> {
            if (game.solo() && game.tier() == tier) ids.add(game.id());
        });
        return List.copyOf(ids);
    }
}
