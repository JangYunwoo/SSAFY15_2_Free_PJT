package com.ssafy.seoulisland.business;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * 사업 운영 v2 규칙 (13번 4-2 · 4-3, {@code BUSINESS_V2_ENABLED}). DB 없이 계산되는 숫자의 원본은 여기 하나다 —
 * 화면은 금액 · 수량 · 평판을 보내지 않고, 보내도 쓰지 않는다.
 */
public final class BusinessV2Rules {
    private BusinessV2Rules() {}

    /** 주간 판매 상한 기본 개수. 상한 = 20 × (1 + (설비 − 1) × 0.5) × (0.5 + 평판/100) × 사업장 × 미션. */
    static final int BASE_SALES = 20;
    /** 설비 단계별 투자비 (index = 단계). Lv1 은 등록에 포함. */
    static final long[] EQUIPMENT_PRICE = { 0, 0, 4_000, 10_000 };
    /** 주간 사업 순이익 상한 (index = 설비 단계, 13번 정할 것 #5). 넘는 차익은 평판 경험치로만. */
    static final long[] PROFIT_CAP = { 0, 1_500, 2_500, 3_500 };
    static final int MAX_EQUIPMENT = 3;
    /** 납품 재고 판매 차익 30% (판매가 = 시장 판매가 × 1.3). */
    static final int MARKUP_BPS = 3_000;
    /** 판매 한 개당 포장비. */
    static final long PACKAGING_PER_UNIT = 2;
    /** 모터스포츠 스폰서 계약 한 칸 값 (정상 완주 1회 = 1칸, 판매 상한까지). 새로 생기는 돈이라 전부 차익. */
    static final long SPONSOR_SLOT_FEE = 30;
    /** 노점(사업장 없음) 판매 상한 배율. */
    static final int STALL_BPS = 5_000;
    /** 활동 미션 2개를 못 채운 주의 판매 상한 배율. */
    static final int MISSIONS_MISSED_BPS = 5_000;
    static final int START_REPUTATION = 30;
    static final int MAX_REPUTATION = 100;
    /** 정산 구간은 최대 7일 (밀린 주는 쌓이지 않는다). */
    static final Duration MAX_PERIOD = Duration.ofDays(7);
    /** 납품 뒤 7일 지나면 값 50%, 14일이면 폐기. */
    static final Duration STALE_AFTER = Duration.ofDays(7);
    static final Duration EXPIRE_AFTER = Duration.ofDays(14);
    /** 업종 변경은 4주에 한 번. */
    static final Duration SECTOR_SWITCH_COOLDOWN = Duration.ofDays(28);
    /** 창고에 둘 수 있는 남은 재고 최대 개수. */
    static final int MAX_STOCK_UNITS = 200;
    /** 한 번에 납품할 수 있는 생선 수 · 작물 한 줄 최대 수량. */
    static final int MAX_DELIVERY_FISH = 50;
    static final int MAX_DELIVERY_CROP = 99;

    // 평판 (0~100)
    static final int REP_MISSIONS_DONE = 10;
    static final int REP_CONTRACT_MET = 5;
    static final int REP_SKIPPED_WEEK = -10;
    static final int REP_PENALTY = -5;
    static final int MAX_SKIPPED_WEEKS = 3;
    /** 수익 상한을 넘은 차익 200냥마다 평판 +1 (최대 +5). */
    static final long REP_OVERFLOW_UNIT = 200;
    static final int REP_OVERFLOW_MAX = 5;
    /** 홍보 전단 인쇄 (13번 5장 · 10장 #9, 자발 회수처): 100냥 · 평판 +2 · 한국시간 주마다 3번. 원장 BUSINESS_PROMOTION. */
    public static final long FLYER_PRINT_PRICE = 100;
    public static final int FLYER_PRINT_REPUTATION = 2;
    public static final int FLYER_PRINTS_PER_WEEK = 3;

    // 활동 미션 목표
    static final int DELIVER_TARGET = 6;
    static final int SPONSOR_RACES_TARGET = 3;
    static final int FLYER_TARGET = 3;
    static final int CUSTOMER_ATTEMPTS = 3;
    static final int MISSIONS_PER_WEEK = 2;

    /** 주간 판매 상한 (개). */
    public static int salesCap(int equipmentLevel, int reputation, int siteBps, boolean missionsDone) {
        int level = Math.max(1, Math.min(MAX_EQUIPMENT, equipmentLevel));
        int rep = Math.max(0, Math.min(MAX_REPUTATION, reputation));
        long v = (long) BASE_SALES * (level + 1) * (50 + rep) * Math.max(0, siteBps) * (missionsDone ? 10_000 : MISSIONS_MISSED_BPS);
        return (int) (v / (2L * 100 * 10_000 * 10_000));
    }

    public static long profitCap(int equipmentLevel) {
        return PROFIT_CAP[Math.max(1, Math.min(MAX_EQUIPMENT, equipmentLevel))];
    }

    /** 다음 설비 단계 투자비 (이미 최고면 0). */
    public static long nextEquipmentPrice(int equipmentLevel) {
        return equipmentLevel >= MAX_EQUIPMENT ? 0 : EQUIPMENT_PRICE[equipmentLevel + 1];
    }

    /** 납품 재고 한 개의 지금 값: 7일 안 100%, 7~14일 50%, 14일 이상 0 (폐기). */
    public static long unitValueAt(long unitValue, Instant deliveredAt, Instant now) {
        Duration age = Duration.between(deliveredAt, now);
        if (age.compareTo(EXPIRE_AFTER) >= 0) return 0;
        if (age.compareTo(STALE_AFTER) >= 0) return unitValue / 2;
        return unitValue;
    }

    public static boolean expired(Instant deliveredAt, Instant now) {
        return Duration.between(deliveredAt, now).compareTo(EXPIRE_AFTER) >= 0;
    }

    public static long markup(long stockValue) {
        return stockValue * MARKUP_BPS / 10_000;
    }

    /** 정산 때 평판 변화 (상한 0~100 은 호출자가). */
    public static int reputationDelta(boolean missionsDone, boolean contractMet, int skippedWeeks, long profitCapCut) {
        int delta = 0;
        if (missionsDone) delta += REP_MISSIONS_DONE;
        if (contractMet) delta += REP_CONTRACT_MET;
        else delta += REP_PENALTY;
        delta += REP_SKIPPED_WEEK * Math.max(0, Math.min(MAX_SKIPPED_WEEKS, skippedWeeks));
        delta += (int) Math.min(REP_OVERFLOW_MAX, Math.max(0, profitCapCut) / REP_OVERFLOW_UNIT);
        return delta;
    }

    public static int clampReputation(int reputation) {
        return Math.max(0, Math.min(MAX_REPUTATION, reputation));
    }

    /**
     * v2 정산 식. 지갑 증감 = 재고 판매 원가 + 보너스 + 차익 − 운영비 − 포장비 − 위약금 − 세금 − 상한 삭감.
     * 순이익(흑자 판정) = 지갑 증감 − 재고 원가 (내 생산물 값은 사업이 만든 돈이 아니다) (+ 예전 세금 식이면 이미 받은 매출).
     *
     * @param revenue    구간 업종 매출 (이미 받은 돈, income_events)
     * @param stockValue 이번에 판 납품 재고의 시장 판매가 합 (납품 때 받지 않은 돈)
     * @param markup     차익 (재고 30% · 모터스포츠 스폰서 칸 값)
     * @param unitsSold  판매 개수 (포장비)
     */
    public static BusinessSector.Statement settle(BusinessSector sector, long revenue, boolean contractMet, long assetValue,
            boolean taxV2, int unitsSold, long stockValue, long markup, int equipmentLevel, int salesCap) {
        long bonus = !contractMet ? 0 : sector == BusinessSector.REAL_ESTATE
                ? Math.min(BusinessSector.RENT_CAP, Math.max(0, assetValue) * BusinessSector.RENT_BPS / 10_000)
                : Math.min(BusinessSector.BONUS_CAP, (revenue + stockValue) * BusinessSector.BONUS_BPS / 10_000);
        long penalty = contractMet ? 0 : BusinessSector.PENALTY;
        long packaging = (long) unitsSold * PACKAGING_PER_UNIT;
        long made = bonus + markup - sector.weeklyOperatingCost - packaging - penalty;
        long beforeTax = taxV2 ? made : revenue + made;
        long tax = beforeTax > 0 ? beforeTax * BusinessSector.TAX_BPS / 10_000 : 0;
        long cut = Math.max(0, made - tax - profitCap(equipmentLevel));
        long coinDelta = stockValue + made - tax - cut;
        long netProfit = (taxV2 ? 0 : revenue) + made - tax - cut;
        return new BusinessSector.Statement(revenue, bonus, sector.weeklyOperatingCost, penalty, tax, netProfit, coinDelta,
                unitsSold, stockValue, markup, packaging, cut, salesCap);
    }

    // ---------------------------------------------------------------- 활동 미션

    public record MissionDef(String code, String label, int target) {}

    /** 업종 기본 미션 (① 납품 · ④ 스폰서 레이스 · 부동산은 유지비). */
    static MissionDef primaryMission(BusinessSector sector) {
        return switch (sector) {
            case FISHERY -> new MissionDef("DELIVER", "직접 잡은 생선 " + DELIVER_TARGET + "마리 납품", DELIVER_TARGET);
            case AGRI -> new MissionDef("DELIVER", "직접 수확한 작물 " + DELIVER_TARGET + "개 납품", DELIVER_TARGET);
            case MOTORSPORT -> new MissionDef("SPONSOR_RACES", "스폰서 로고 달고 레이스 " + SPONSOR_RACES_TARGET + "회 완주", SPONSOR_RACES_TARGET);
            case REAL_ESTATE -> new MissionDef("UPKEEP", "이번 주 집 유지비 내기", 1);
        };
    }

    static final MissionDef CUSTOMER = new MissionDef("CUSTOMER", "가게 손님 주문 맞추기 1회", 1);
    static final MissionDef FLYER = new MissionDef("FLYER", "홍보 전단 배포 (명소 안내 지점 " + FLYER_TARGET + "곳 방문)", FLYER_TARGET);

    /** 주마다 서버가 3개 중 2개를 고른다 (사업 · 주로 정해져 다시 불러도 같다). */
    public static List<MissionDef> weeklyMissions(BusinessSector sector, UUID businessId, LocalDate week) {
        List<MissionDef> all = List.of(primaryMission(sector), CUSTOMER, FLYER);
        int drop = Math.floorMod(businessId.hashCode() * 31 + Long.hashCode(week.toEpochDay()), all.size());
        return java.util.stream.IntStream.range(0, all.size()).filter(i -> i != drop).mapToObj(all::get).toList();
    }

    /** 손님 주문 (주문 설명 → 보기 3개 중 맞는 것). 정답은 화면에 보내지 않는다. */
    public record CustomerOrder(String hint, List<String> options, String answer) {}

    private static final List<CustomerOrder> ORDERS_FISHERY = List.of(
            new CustomerOrder("잔칫상에 올릴 붉은 생선을 찾아요.", List.of("참돔", "멸치", "고등어"), "참돔"),
            new CustomerOrder("국물 내기 좋은 작은 생선을 찾아요.", List.of("우럭", "멸치", "참돔"), "멸치"),
            new CustomerOrder("매운탕 끓일 검은 생선을 찾아요.", List.of("전갱이", "참돔", "우럭"), "우럭"));
    private static final List<CustomerOrder> ORDERS_AGRI = List.of(
            new CustomerOrder("샐러드에 넣을 잎채소를 찾아요.", List.of("딸기", "상추", "토마토"), "상추"),
            new CustomerOrder("케이크 위에 올릴 빨간 과일을 찾아요.", List.of("딸기", "상추", "토마토"), "딸기"),
            new CustomerOrder("파스타 소스로 쓸 채소를 찾아요.", List.of("상추", "토마토", "딸기"), "토마토"));
    private static final List<CustomerOrder> ORDERS_MOTORSPORT = List.of(
            new CustomerOrder("스폰서가 로고를 붙일 자리를 물어요 — 가장 잘 보이는 곳은?", List.of("트렁크 안", "차 지붕 · 옆면", "바퀴 안쪽"), "차 지붕 · 옆면"),
            new CustomerOrder("관중이 다음 레이스 시간을 물어요 — 어디서 확인하나요?", List.of("레이싱 센터 일정판", "수산시장", "카페 메뉴판"), "레이싱 센터 일정판"),
            new CustomerOrder("팬이 사인을 받고 싶대요 — 무엇에 해 줄까요?", List.of("헬멧 · 모자", "엔진 오일", "타이어 안쪽"), "헬멧 · 모자"));
    private static final List<CustomerOrder> ORDERS_REAL_ESTATE = List.of(
            new CustomerOrder("세입자가 물이 샌대요 — 누구를 부를까요?", List.of("배관 수리공", "요리사", "택시 기사"), "배관 수리공"),
            new CustomerOrder("손님이 조용한 집을 찾아요 — 어디를 보여 줄까요?", List.of("공사장 옆", "공원 옆 높은 층", "기찻길 옆"), "공원 옆 높은 층"),
            new CustomerOrder("계약 전에 꼭 보여 줄 서류는?", List.of("등기부 등본", "영화표", "메뉴판"), "등기부 등본"));

    public static CustomerOrder customerOrder(BusinessSector sector, UUID businessId, LocalDate week) {
        List<CustomerOrder> orders = switch (sector) {
            case FISHERY -> ORDERS_FISHERY;
            case AGRI -> ORDERS_AGRI;
            case MOTORSPORT -> ORDERS_MOTORSPORT;
            case REAL_ESTATE -> ORDERS_REAL_ESTATE;
        };
        return orders.get(Math.floorMod(businessId.hashCode() + Long.hashCode(week.toEpochDay()) * 7, orders.size()));
    }
}
