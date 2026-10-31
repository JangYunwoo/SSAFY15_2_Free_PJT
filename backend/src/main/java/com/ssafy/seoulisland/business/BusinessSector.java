package com.ssafy.seoulisland.business;

import java.util.List;

import com.ssafy.seoulisland.economy.IncomeSource;

/**
 * 4막 사업 업종 (2번작업 7단계). 가격 · 계약 · 정산 숫자의 원본은 여기 하나다 — AI 나 클라이언트가 정하지 않는다.
 *
 * <p>매출은 새로 만들지 않고 기존 수입 원장({@code income_events})의 업종 콘텐츠를 묶어 센다.
 * {@code contractTarget} = 한 정산 구간에 채워야 할 판매(정상 종료) 건수. 부동산 운영은 "그 주 집 · 차 유지비 정산 1회" 다.
 */
public enum BusinessSector {
    FISHERY("수산 유통", "직접 잡은 물고기를 계약 수량만큼 판다", List.of(IncomeSource.FISHING), 12, 3_000, 800),
    AGRI("농산 유통", "직접 수확한 작물을 계약 수량만큼 판다", List.of(IncomeSource.FARMING), 12, 3_000, 800),
    MOTORSPORT("모터스포츠", "카트 · 레이스를 계약 횟수만큼 정상 완주한다", List.of(IncomeSource.KART, IncomeSource.RACING), 8, 5_000, 1_200),
    REAL_ESTATE("부동산 운영", "보유 부동산의 유지비를 내고 임대 정산을 받는다", List.of(IncomeSource.PROPERTY), 1, 8_000, 1_000);

    /** 계약을 채우면 받는 보너스 = 매출의 20% (최대 2,000냥). 부동산 운영은 보유 부동산 매입가의 2% 임대료 (최대 3,000냥). */
    static final int BONUS_BPS = 2_000;
    static final long BONUS_CAP = 2_000;
    static final int RENT_BPS = 200;
    static final long RENT_CAP = 3_000;
    /** 계약을 못 채우면 내는 위약금. */
    static final long PENALTY = 500;
    /** 세율: 세전 이익(매출 + 보너스 − 운영비 − 위약금)의 10%, 이익이 없으면 0. */
    static final int TAX_BPS = 1_000;

    public final String label;
    public final String description;
    public final List<IncomeSource> contents;
    public final int contractTarget;
    public final long registrationFee;
    public final long weeklyOperatingCost;

    BusinessSector(String label, String description, List<IncomeSource> contents, int contractTarget, long registrationFee,
            long weeklyOperatingCost) {
        this.label = label; this.description = description; this.contents = contents; this.contractTarget = contractTarget;
        this.registrationFee = registrationFee; this.weeklyOperatingCost = weeklyOperatingCost;
    }

    public List<String> contentKeys() {
        return contents.stream().map(Enum::name).toList();
    }

    /** 한 정산의 숫자. DB 없이 계산되는 규칙. */
    public record Statement(long revenue, long bonus, long operatingCost, long penalty, long tax, long netProfit, long coinDelta) {}

    /**
     * @param revenue     구간 매출 (이미 받은 판매 대금)
     * @param contractMet 계약 수량을 채웠는가
     * @param assetValue  부동산 운영의 보유 부동산 매입가 합 (다른 업종은 무시)
     */
    public Statement settle(long revenue, boolean contractMet, long assetValue) {
        long bonus = !contractMet ? 0 : this == REAL_ESTATE
                ? Math.min(RENT_CAP, Math.max(0, assetValue) * RENT_BPS / 10_000)
                : Math.min(BONUS_CAP, revenue * BONUS_BPS / 10_000);
        long penalty = contractMet ? 0 : PENALTY;
        long beforeTax = revenue + bonus - weeklyOperatingCost - penalty;
        long tax = beforeTax > 0 ? beforeTax * TAX_BPS / 10_000 : 0;
        return new Statement(revenue, bonus, weeklyOperatingCost, penalty, tax, beforeTax - tax,
                bonus - weeklyOperatingCost - penalty - tax);
    }
}
