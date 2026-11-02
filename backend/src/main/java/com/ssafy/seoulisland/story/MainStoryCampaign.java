package com.ssafy.seoulisland.story;

import java.util.List;

/**
 * 2번작업 메인 스토리 막 구조 (프롤로그 · 1막~5막 · 피날레). DB 를 읽지 않는 순수 규칙.
 *
 * <p>1~6장 진행(main_story_progress · StoryProgressionService)은 그대로 두고 막으로 묶는다.
 * 6장을 끝낸 뒤의 장기 본편은 {@code main_story_campaign.act} 가 정한다 (ACT3 → ACT4 → ACT5 → FINALE → FREE_PLAY).
 * 각 단계의 {@code evidence} 는 그 단계를 증명하는 서버 원장이다 — 버튼 · 방문만으로는 넘어가지 않는다.
 * {@code planned=true} 는 아직 구현하지 않은 막이다 (지금은 없음).
 */
public final class MainStoryCampaign {
    public record Step(String code, String title, String evidence) {}

    public record Act(String code, String title, String goal, List<Integer> chapters, String prerequisite,
            boolean planned, List<Step> steps) {}

    public static final List<Act> ACTS = List.of(
            new Act("PROLOGUE", "프롤로그 · 서울에 도착하다", "이동 · 지도 · 상호작용 · 교통을 익힌다", List.of(1), null, false, List.of(
                    new Step("MEET_KIMSSAFY", "김싸피와 고정 대사로 재회", "main_story_step_completions"),
                    new Step("TOUR_GWANGHWAMUN", "경복궁 한 바퀴 걷기", "server_position_checkpoints"),
                    new Step("OPEN_MAP", "큰 지도 열기", "client_ui_event"),
                    new Step("WALK_TO_HONGDAE", "걸어서 홍대 가기", "server_position|npc_dialog"),
                    new Step("EXPLORE_HONGDAE", "홍대 세 곳 둘러보기", "server_position_checkpoints"),
                    new Step("TALK_TO_LOCAL", "첫 주민과 고정 대화", "npc_dialog"),
                    new Step("DISCOVER_FIRST_PLACE", "시작 지점 밖 장소 발견", "player_place_discoveries"))),
            new Act("ACT1", "1막 · 내 힘으로 첫 돈을 벌다", "배달 · 미니게임 · 낚시 · 농사로 실제 수입을 만든다", List.of(2), "PROLOGUE", false, List.of(
                    new Step("RIDE_TO_BORI", "지하철로 보리에게 (다른 방법도 인정)", "subway_arrival|npc_dialog|player_place_discoveries"),
                    new Step("TRY_DELIVERY", "과일 배달 급여", "coin_transactions:QUEST_REWARD"),
                    new Step("TRY_MINIGAME", "미니게임 보상", "coin_transactions:GAME_REWARD+minigame_runs"),
                    new Step("TRY_FISHING", "물고기 판매", "coin_transactions:FISH_SALE"),
                    new Step("TRY_FARMING", "심고 물 주기", "business_operations:FARM_WATER"),
                    new Step("FARM_HARVEST", "첫 수확", "item_transactions:FARM_HARVEST"),
                    new Step("SELL_AT_BOOTH", "수확한 작물 판매", "item_transactions+coin_transactions:FARM_CROP_SELL"),
                    new Step("EARN_ACT1_INCOME", "수입 원장 3종 + 1막 순수입 목표", "coin_transactions:IncomeSource"))),
            new Act("ACT2", "2막 · 내 집과 내 차를 마련하다", "면허 · 첫 레이스 · 첫 차 · 첫 집과 대출", List.of(3, 4), "ACT1", false, List.of(
                    new Step("COMPLETE_WALKING_CHALLENGE", "자동차 매장까지 두 발 레이스", "server_position_checkpoints"),
                    new Step("GET_DRIVING_LICENSE", "운전면허 시험 합격", "driving_license_tests:PASSED"),
                    new Step("RECEIVE_FIRST_VEHICLE", "냥을 내고 첫 차 사기 (무료 차 없음)", "coin_transactions:VEHICLE_SAVE|VEHICLE_MODEL_PURCHASE|DRAWN_VEHICLE_SAVE|MARKET_BUY(vehicle_trades)"),
                    new Step("COMPLETE_FIRST_RACE", "일반전 한 판 완주", "racing_results:NOT_DNF+mode<>arcade"),
                    new Step("COMPLETE_ITEM_RACE", "아이템전 한 판 완주", "racing_results:NOT_DNF+mode=arcade"),
                    new Step("CONSULT_REALTOR", "부동산 상담", "player_profiles.story"),
                    new Step("BUY_FIRST_HOME", "대출 끼고 첫 집 구매", "loans+coin_transactions:PROPERTY_BUY"),
                    new Step("REPAY_STORY_LOAN", "대출 한 번 상환", "coin_transactions:LOAN_REPAY"),
                    new Step("SETTLE_UPKEEP", "집 · 차 유지비 내고 잔액 남기기", "upkeep_settlements:balance_after"),
                    new Step("BUILD_NPC_AFFECTION", "주민 부탁 완료", "npc_requests:done"),
                    new Step("TRY_TEAM_SPORT", "오리배 한 판", "duckboat_room_results|minigame_runs"))),
            new Act("ACT3", "3막 · 서울섬의 모든 삶을 경험하다", "콘텐츠 여권의 필수 칸을 모두 채운다 (전투 · 협동 · 카지노 체험 포함, 혼자서도 가능)", List.of(5, 6), "ACT2", false, List.of(
                    new Step("FULFILL_NPC_COMMISSION", "레미의 전달 부탁", "npc_requests:deliver"),
                    new Step("COMBINE_CLUES", "다섯 보물 단서 조합", "player_treasures"),
                    new Step("CLUE_JAMSIL", "석촌호수 러버덕", "rubber_duck_interaction"),
                    new Step("CONTENT_PASSPORT", "콘텐츠 여권 완성", "player_passport_entries"))),
            new Act("ACT4", "4막 · 나만의 사업을 운영하다", "한 업종에서 주간 정산 3회 (2회 이상 흑자)", List.of(), "ACT3", false, List.of(
                    new Step("REGISTER_BUSINESS", "업종 선택과 사업자 등록", "business_profiles+coin_transactions:BUSINESS_REGISTRATION"),
                    new Step("WEEKLY_SETTLEMENTS", "한 업종에서 주간 정산 3회 · 흑자 2회", "business_settlements"))),
            new Act("ACT5", "5막 · 서울의 부자가 되다", "자산 · 숙련 · 사업 · 콘텐츠 경험을 한 번에 확인한다 (FinaleService)", List.of(), "ACT4", false, List.of(
                    new Step("PREMIUM_APARTMENT", "프리미엄 아파트 보유 · 연체 없음 · 유지비 정산", "property_parcels:APARTMENT+PENTHOUSE+upkeep_settlements"),
                    new Step("RACING_MASTERY", "레이싱 숙련 (kart Lv 15)", "player_game_xp:kart"),
                    new Step("GAME_MASTERY", "모든 게임 숙련 (Lv 15)", "player_game_xp"),
                    new Step("BUSINESS", "사업 정산 3회 · 흑자 2회", "business_settlements"),
                    new Step("PASSPORT", "콘텐츠 여권 필수 칸 전부", "player_passport_entries"),
                    new Step("BATTLE_ROYALE", "배틀로얄 정상 경기 5회 · 상위권 1회", "battle_results|battle_practice_results"),
                    new Step("ACTIVE_DAYS", "서로 다른 활동일 14일", "player_activity_days"))),
            new Act("FINALE", "피날레 · 서울에서 살아낸 나의 이야기", "개인 기록 기반 엔딩 애니메이션", List.of(), "ACT5", false, List.of(
                    new Step("CONFIRM_COMPLETION", "본편 완료 확정과 보상 (한 번만)", "main_story_finale+main_story_reward_claims:FINALE_ENDING"),
                    new Step("ENDING_VIDEO", "엔딩 재생 또는 건너뛰기", "main_story_finale.ending_status"))));

    private MainStoryCampaign() {
    }

    /**
     * 지금 막. 6장 진행 중이면 장으로, 6장을 끝냈으면 캠페인 행(없으면 ACT3)으로 정한다.
     * PAUSED 도 진행 위치 기준이다.
     */
    public static String actOf(int chapter, String status, String campaignAct) {
        if ("COMPLETED".equals(status)) return campaignAct == null ? "ACT3" : campaignAct;
        for (Act act : ACTS) if (act.chapters().contains(chapter)) return act.code();
        return "PROLOGUE";
    }

    public static Act act(String code) {
        return ACTS.stream().filter(a -> a.code().equals(code)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("unknown act " + code));
    }

    /** 막 진행 상태: COMPLETED · ACTIVE · LOCKED (FREE_PLAY 면 모두 완료). */
    public static String statusOf(String act, String current) {
        if ("FREE_PLAY".equals(current)) return "COMPLETED";
        int index = indexOf(act), at = indexOf(current);
        return index < at ? "COMPLETED" : index == at ? "ACTIVE" : "LOCKED";
    }

    private static int indexOf(String code) {
        for (int i = 0; i < ACTS.size(); i++) if (ACTS.get(i).code().equals(code)) return i;
        return ACTS.size();
    }
}
