package com.ssafy.seoulisland.coop;

import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

/**
 * 협동 건설 퀘스트 설정 ({@code app.coop.*}). 시간은 모두 밀리초, 거리는 섬 좌표(칸).
 *
 * @param minPlayers      시작에 필요한 최소 인원
 * @param maxPlayers      한 판 최대 인원
 * @param countdownMs     전원 준비 뒤 시작까지
 * @param durationMs      한 판 길이
 * @param graceMs         연결이 끊긴 사람을 기다려 주는 시간 (지나면 나간 것으로 침)
 * @param idleTtlMs       아무 일 없는 대기 세션을 치우기까지
 * @param resultTtlMs     끝난 판의 결과를 보여 주는 시간
 * @param perPlayerGoal   시작 인원 1명당 조립 목표
 * @param carryMax        한 번에 들 수 있는 자재 수
 * @param respawnMs       주운 자리에 자재가 다시 생기기까지
 * @param costPerAssembly 조립 1회에 쓰는 자재 수
 * @param holdMs          조립 슬롯에서 버텨야 하는 시간
 * @param reach           줍기·납품·조립이 되는 거리 (서버 위치 검사는 여기에 slack 을 더함)
 * @param slack           클라이언트 위치 오차를 봐 주는 여유
 * @param baseReward      성공한 판의 기본 보상
 * @param bonusPool       기여 비율로 나누는 보너스 총액
 * @param bonusCap        한 사람 보너스 상한
 * @param recruitGapMs    같은 현장 모집 알림 최소 간격
 * @param sites           공사 현장 목록 (프론트 랜드마크 좌표와 같아야 함)
 */
@ConfigurationProperties("app.coop")
public record CoopSettings(
        int minPlayers,
        int maxPlayers,
        long countdownMs,
        long durationMs,
        long graceMs,
        long idleTtlMs,
        long resultTtlMs,
        int perPlayerGoal,
        int carryMax,
        long respawnMs,
        int costPerAssembly,
        long holdMs,
        double reach,
        double slack,
        int baseReward,
        int bonusPool,
        int bonusCap,
        long recruitGapMs,
        List<Site> sites,
        boolean skillGame) {

    public CoopSettings(int minPlayers,int maxPlayers,long countdownMs,long durationMs,long graceMs,
            long idleTtlMs,long resultTtlMs,int perPlayerGoal,int carryMax,long respawnMs,
            int costPerAssembly,long holdMs,double reach,double slack,int baseReward,int bonusPool,
            int bonusCap,long recruitGapMs,List<Site> sites) {
        this(minPlayers,maxPlayers,countdownMs,durationMs,graceMs,idleTtlMs,resultTtlMs,perPlayerGoal,
                carryMax,respawnMs,costPerAssembly,holdMs,reach,slack,baseReward,bonusPool,bonusCap,recruitGapMs,sites,false);
    }

    /** 현장 하나. 납품함·슬롯·자재 자리는 현장 중심 기준 상대 좌표 */
    public record Site(String id, String name, double x, double z, double zoneRadius,
            Point bin, List<Point> slots, List<Point> spawns) {

        double binX() { return x + bin.x(); }
        double binZ() { return z + bin.z(); }
    }

    public record Point(double x, double z) {}

    @ConstructorBinding
    public CoopSettings {
        if (minPlayers <= 0) minPlayers = 2;
        if (maxPlayers <= 0) maxPlayers = 4;
        if (countdownMs <= 0) countdownMs = 3_000;
        if (durationMs <= 0) durationMs = 300_000;
        if (graceMs <= 0) graceMs = 60_000;
        if (idleTtlMs <= 0) idleTtlMs = 600_000;
        if (resultTtlMs <= 0) resultTtlMs = 120_000;
        if (perPlayerGoal <= 0) perPlayerGoal = 25;
        if (carryMax <= 0) carryMax = 3;
        if (respawnMs <= 0) respawnMs = 5_000;
        if (costPerAssembly <= 0) costPerAssembly = 2;
        if (holdMs <= 0) holdMs = 4_000;
        if (reach <= 0) reach = 1.2;
        if (slack < 0) slack = 0;
        if (baseReward < 0) baseReward = 0;
        if (bonusPool < 0) bonusPool = 0;
        if (bonusCap < 0) bonusCap = 0;
        if (recruitGapMs <= 0) recruitGapMs = 180_000;
        sites = sites == null ? List.of() : List.copyOf(sites);
    }

    Site site(String id) {
        return sites.stream().filter(s -> s.id().equals(id)).findFirst().orElse(null);
    }
}
