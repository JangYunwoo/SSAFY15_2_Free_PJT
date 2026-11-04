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
 *   <li>C급: 처음부터 열림 (메인 스토리 v2 0-7 R7). 예전에는 1차 메인(1~2장)을 끝내야 열렸다</li>
 *   <li>2차 메인 = 3~4단계 → 끝내면(5단계 진입) B급 전체</li>
 *   <li>3차 메인 = 5~6단계 → 메인 스토리 완료(COMPLETED) 시 A급 전체</li>
 * </ul>
 * 임무 예외: 지금 진행 중인(ACTIVE) 단계가 요구하는 체험은 그 등급이 잠겨 있어도 들어갈 수 있다 ({@link #MISSIONS}).
 * 맛보기: 아직 안 열린 B · A급 중 {@link #TASTE_CONTENT} 는 하루 한 판, 보상 · 랭킹 없이 들어갈 수 있다 ({@link ContentTierGate}).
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

    /** 임무 예외 한 줄: 그 장(chapters)의 그 단계에서만 연다. 단계 코드 → 장 · 콘텐츠 */
    private record Mission(List<Integer> chapters, List<String> content) {
        Mission(int chapter, List<String> content) {
            this(List.of(chapter), content);
        }

        static Mission of(int chapter, String... content) {
            return new Mission(List.of(chapter), List.of(content));
        }

        static Mission of(List<Integer> chapters, String... content) {
            return new Mission(chapters, List.of(content));
        }
    }

    /**
     * 진행 중인 단계가 요구해서 잠겨 있어도 여는 콘텐츠 (임무 예외).
     * 새 단계가 잠긴 콘텐츠를 요구하면 여기에 한 줄 {@code Map.entry("STEP_CODE", Mission.of(장, "콘텐츠 코드" ...))} 만 더한다.
     * 아직 없는 단계 코드의 줄은 그 단계가 생길 때까지 아무 것도 열지 않는다.
     * (C급은 처음부터 열려 있어 C급 콘텐츠는 여기에 둘 필요가 없다. 예전 줄은 게이트 규칙이 바뀌어도 그대로 둔다.)
     */
    private static final Map<String, Mission> MISSIONS = Map.ofEntries(
            // 3장: C급 미니게임 아무거나 한 판 (C급이 처음부터 열려 지금은 확인용)
            Map.entry("TRY_MINIGAME", new Mission(3, soloGamesOf(ContentTier.C))),
            // 3장: 물가 낚시 (낚시 미니게임 포함) → 수산시장 판매
            Map.entry("TRY_FISHING", Mission.of(3, "FISHING", "fish")),
            // 3장: 정착 지원금(메일) → 부동산에서 텃밭 분양 → 씨앗 · 심기 · 물 · 수확 → 작물 판매
            Map.entry("TRY_FARMING", Mission.of(3, "FARMING", "PROPERTY")),
            // 3장 먹고살기는 첫 수확과 농부의마켓 판매까지 농사 기능을 이어서 연다.
            Map.entry("FARM_HARVEST", Mission.of(3, "FARMING")),
            Map.entry("SELL_AT_BOOTH", Mission.of(3, "FARMING")),
            // 2단계 첫 자동차: 면허 → 서버 판정 첫 레이스 (예전 순서로 3단계 운전에 있던 진행자도)
            Map.entry("GET_DRIVING_LICENSE", Mission.of(List.of(2, 3), "RACING")),
            Map.entry("CREATE_STARTER_VEHICLE", Mission.of(List.of(2), "RACING")),
            Map.entry("COMPLETE_FIRST_RACE", Mission.of(List.of(2, 3), "RACING")),
            // 3장 (v2 S8): 도봉 레이싱 센터 카트 한 판
            // 4장 (v2 S9): 오리배 한 판 (방 또는 미니게임 · 봇 인정). 축구는 선택 의뢰라 넣지 않는다
            Map.entry("TRY_TEAM_SPORT", Mission.of(4, "duckboat", "duckboatmulti")));

    /**
     * 맛보기(하루 한 판, 보상 · 랭킹 · 시즌 없음)를 지원하는 콘텐츠. 서버가 "이번 판은 맛보기"를 확실히 표시하고
     * 보상 · 랭킹 코드가 건너뛸 수 있는 것만 둔다 — 지금은 섬 미니게임 티켓(minigame_runs → TASTE)으로 도는 혼자 게임뿐이다.
     * 나머지(농사 · 카지노 · 레이싱 · 협동 공사 · 배틀로얄 · 서바이벌 · 멀티 방 · 카트 방)는 잠기면 그대로 잠김.
     */
    public static final List<String> TASTE_CONTENT = tasteableSoloGames();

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
            case C -> true; // R7: 처음부터 열림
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
        Mission mission = MISSIONS.get(step);
        return mission == null || !mission.chapters().contains(chapter) ? List.of() : mission.content();
    }

    /** 맛보기를 지원하는 콘텐츠인가 ({@link #TASTE_CONTENT}). 열려 있는지는 따로 본다. */
    public static boolean tasteable(String code) {
        return code != null && TASTE_CONTENT.contains(code);
    }

    /** 등급이 열렸거나 지금 임무가 요구하면 true. 등급 없는 코드는 항상 true. */
    public static boolean playable(String code, int chapter, String step, String status, boolean everything) {
        Optional<ContentTier> tier = tierOf(code);
        if (tier.isEmpty() || everything || actCompleted(tier.get(), chapter, status)) return true;
        return missionContent(chapter, step, status).contains(code);
    }

    private static List<String> tasteableSoloGames() {
        List<String> ids = new ArrayList<>();
        GameCatalog.all().values().forEach(game -> {
            // 싱글 건설은 공사장 대기실에서 시작하며 맛보기 진입·결과 화면을 지원하지 않는다.
            if (game.solo() && !"construction".equals(game.id()) && game.tier() != null && game.tier() != ContentTier.C) ids.add(game.id());
        });
        return List.copyOf(ids);
    }

    private static List<String> soloGamesOf(ContentTier tier) {
        List<String> ids = new ArrayList<>();
        GameCatalog.all().values().forEach(game -> {
            if (game.solo() && game.tier() == tier) ids.add(game.id());
        });
        return List.copyOf(ids);
    }
}
