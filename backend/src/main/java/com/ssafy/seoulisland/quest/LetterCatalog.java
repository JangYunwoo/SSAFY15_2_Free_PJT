package com.ssafy.seoulisland.quest;

import java.util.List;
import java.util.Optional;

/**
 * 새 퀘스트 1차 (2026-11-05): 주민이 보내는 짧은 편지 목록.
 * starter 편지(물고기 · 야경 · 면허)는 몽실 사장 인사가 끝나면 한꺼번에 오고 (황금딸기는 밭을 살 돈이 있어야 해서 나중에), 나머지는 하나씩 직전과 다른 종류를 먼저 골라 보낸다 ({@link LetterService#next}).
 *
 * <p>action: 화면이 편지의 [가 보기] 단추로 할 일 (engine.guideMainStoryJob 종류 · 'license' 는 면허 시험장 안내).
 * done: 편지가 온 뒤의 증거로 끝났는지 본다 ({@link LetterService#done}) · 끝내면 reward 냥.
 */
public final class LetterCatalog {
    private LetterCatalog() {}

    /** 편지 종류 — 다음 편지는 직전과 다른 종류에서 먼저 고른다 */
    public enum Category { FISH, FARM, SIGHT, MONEY, RIDE, STYLE, PEOPLE }

    /** 끝났는지 보는 증거 (모두 편지가 온 뒤에 한 것만) */
    public enum Done { FISH_CAUGHT, GOLDEN_STRAWBERRY, NIGHT_VIEW, LICENSE_PASSED, NEW_DRAWN_CAR }

    /** 편지 하나 끝낼 때 주는 냥 (아이템 보상은 나중에) */
    public static final int REWARD_COINS = 100;

    /**
     * face: 화면이 그릴 보낸 사람 얼굴 (farmer · mayor · examiner · cardealer …) · task: 목록 슬롯에 보일 짧은 할 일
     * title · body: 폰 메일 제목 · 편지 본문 · starter: 몽실 사장 인사 뒤 처음에 한꺼번에 오는 편지
     */
    public record Letter(String code, String sender, String face, Category category, String task, String title, String body,
                         String action, Done done, boolean starter) {}

    /** 물고기 편지: 편지가 온 뒤 잡은 물고기 수 */
    public static final int FISH_NEEDED = 3;

    public static final List<Letter> LETTERS = List.of(
            new Letter("FISH_THREE", "건어물상 파도", "pado", Category.FISH, "물고기 3마리 잡기", "파도의 편지 · 물고기 3마리 잡기",
                    "싱싱한 물고기가 3마리 필요해.",
                    "fishing_spot", Done.FISH_CAUGHT, true),
            new Letter("NIGHT_VIEW", "냥시장", "mayor", Category.SIGHT, "서울 야경 보기", "냥시장의 편지 · 서울 야경 보기",
                    "서울에 온 걸 환영해요! 해 질 녘 서울 풍경이 얼마나 아름다운지 몰라요. 저녁 6시에서 9시 사이에 남산타워에서 확인해 보세요.",
                    "namsan", Done.NIGHT_VIEW, true),
            new Letter("LICENSE", "시험관 박문기", "examiner", Category.RIDE, "면허 발급받기", "박문기의 편지 · 면허 발급받기",
                    "자유롭게 다니고 싶으신가요? 빠른 시일 내로 운전면허를 따러 오세요.",
                    "license", Done.LICENSE_PASSED, true),
            new Letter("GOLDEN_STRAWBERRY", "농부 보리", "farmer", Category.FARM, "황금딸기 수확하기", "보리의 편지 · 황금딸기 수확하기",
                    "반짝이는 건 언제나 예쁘지. 딸기를 수확하다 보면 가끔 황금색 딸기가 나올 거야!",
                    "farming", Done.GOLDEN_STRAWBERRY, false),
            new Letter("NEW_CAR", "부릉 사장", "cardealer", Category.RIDE, "새 차 하나 그리기", "부릉 사장의 편지 · 새 차 하나 만들어 줘",
                    "멍! 요즘 손님들이 새 차를 찾는다멍. 자동차 매장에 와서 네가 직접 그린 차 한 대만 만들어 줄래? 정면이랑 옆모습이면 충분하다멍!",
                    "garage_draw", Done.NEW_DRAWN_CAR, false));

    public static Optional<Letter> find(String code) {
        return LETTERS.stream().filter(l -> l.code().equals(code)).findFirst();
    }
}
