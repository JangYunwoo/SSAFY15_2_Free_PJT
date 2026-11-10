package com.ssafy.seoulisland.economy;

import java.util.Arrays;
import java.util.List;

/**
 * 콘텐츠별 수입원 표 (2번작업 4단계 "한 표로 관리"). 밸런스 숫자의 원본은 여기 하나다.
 *
 * <p>{@code hourlyIncome} · {@code hourlyCost} 는 중간 숙련 사용자가 그 콘텐츠만 1시간 했을 때의 설계 목표(냥)이고,
 * 실제 값은 관리자 화면이 {@code income_events} 로 p50/p90 을 계산해 옆에 보여 준다.
 * {@code dailyCap} 은 그 수입이 묶이는 하루 한도 이름이다 (GAME_REWARD 3000 · FISH_SALE 2000 · 없음).
 * {@code fatigue=true} 인 수입원만 같은 콘텐츠 연속 반복 시 지급이 줄어든다 ({@link IncomeFatigue}).
 *
 * <p>카지노는 수입원이 아니다 ({@code countsAsIncome=false}): 기대 수익이 0보다 낮고 시뮬레이션 · 순수입에서 뺀다.
 */
public enum IncomeSource {
    DELIVERY("배달 · 일일 의뢰", "초반", CoinReasonType.QUEST_REWARD, 600, 0, "없음 (의뢰 수량 제한)", "의뢰 연속 완료 보너스", false, true),
    /** 주민 부탁 (npc/NpcRequestRows · resources/npc/requests.json). 부탁 전용 하루 한도 800, 반복 감소 없음 (13번 9-3). */
    NPC_REQUEST("주민 부탁", "생활", CoinReasonType.QUEST_REWARD, 800, 0, "NPC_REQUEST", "주민 친밀도 · 선물", false, true),
    MINIGAME("C급 미니게임", "초반", CoinReasonType.GAME_REWARD, 700, 0, "GAME_REWARD", "콘텐츠 XP · 최고 기록", true, true),
    FISHING("바다낚시 판매", "생활", CoinReasonType.FISH_SALE, 9000, 0, "FISH_SALE", "희귀 어종 도감", false, true),
    FARMING("농사 수확 판매", "생활", CoinReasonType.FARM_CROP_SELL, 750, 250, "없음 (작물 성장 시간)", "텃밭 확장 · 비료", false, true),
    MARKET("시장 부스 판매", "생활", CoinReasonType.MARKET_SELL, 400, 0, "없음", "-", false, true),
    KART("카트 그랑프리", "실력", CoinReasonType.GAME_REWARD, 900, 0, "GAME_REWARD", "레이싱 숙련 XP", true, true),
    RACING("도로 레이스 · 리그 · 랭킹전", "실력", CoinReasonType.GAME_REWARD, 900, 0, "GAME_REWARD", "레이싱 숙련 XP · 리그 보상", true, true),
    SURVIVAL("서바이벌 · 배틀", "실력", CoinReasonType.GAME_REWARD, 800, 0, "GAME_REWARD", "보스 기여 보너스 · 랭킹", true, true),
    DUCKBOAT("오리배 · 축구", "협동", CoinReasonType.GAME_REWARD, 700, 0, "GAME_REWARD", "팀 순위 보상", true, true),
    COOP_BUILD("협동 건설 · 생존", "협동", CoinReasonType.GAME_REWARD, 700, 0, "GAME_REWARD", "기여도 정산", true, true),
    PROPERTY("부동산 수입", "자산", CoinReasonType.PROPERTY_INCOME, 0, 0, "없음 (유지비 차감 후 분당 순수익)", "부동산 등급", false, true),
    CASINO("카지노 (체험 전용)", "체험", CoinReasonType.CASINO_PRIZE, 0, 0, "칩 교환", "-", false, false);

    public final String label;
    public final String stage;
    public final CoinReasonType reason;
    public final long hourlyIncome;
    public final long hourlyCost;
    public final String dailyCap;
    public final String masteryReward;
    public final boolean fatigue;
    public final boolean countsAsIncome;

    IncomeSource(String label, String stage, CoinReasonType reason, long hourlyIncome, long hourlyCost, String dailyCap,
            String masteryReward, boolean fatigue, boolean countsAsIncome) {
        this.label = label; this.stage = stage; this.reason = reason; this.hourlyIncome = hourlyIncome; this.hourlyCost = hourlyCost;
        this.dailyCap = dailyCap; this.masteryReward = masteryReward; this.fatigue = fatigue; this.countsAsIncome = countsAsIncome;
    }

    /** 시간당 순수입 설계 목표 (수입 − 비용). */
    public long hourlyNet() {
        return hourlyIncome - hourlyCost;
    }

    /** 플레이로 버는 정상 수입원 (카지노 · 수동 자산 수입 제외). 1막 · 시뮬레이션의 "돈벌이 수단" 목록. */
    public static List<IncomeSource> activeEarners() {
        return Arrays.stream(values()).filter(s -> s.countsAsIncome && s.hourlyIncome > 0).toList();
    }

    /** 1막 "서로 다른 수입 원장 3종" 에 쓰는 원장 사유 (카지노 · 지원금 · 관리자 지급 제외). */
    public static List<String> incomeReasons() {
        return Arrays.stream(values()).filter(s -> s.countsAsIncome).map(s -> s.reason.name()).distinct().toList();
    }
}
