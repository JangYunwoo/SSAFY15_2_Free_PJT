package com.ssafy.seoulisland.racing.league;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService;
import org.springframework.stereotype.Service;

/**
 * 레이싱 경험치 (레이싱 경험 5단계): 1위 10점, 한 순위 내려갈 때마다 1점씩 (11위 이하 · 미완주 0). 레벨 = 1 + xp / 50.
 * RP 와 따로 쌓기만 한다. award 는 결과 저장과 같은 트랜잭션 안에서만 부른다 (재전송 = 저장된 응답이라 두 번 안 줌).
 *
 * <p>혼자 하기(기본 레이스 · 아케이드, 랭크전 빼고): 서버 AI 기록으로 순위가 나는 판은 순위 점수, 순위가 없는 판(AI 0 · 아케이드)은
 * 서버가 구간을 검증한 완주 한 판에 {@link #SOLO_FINISH_POINTS}점. 둘 다 합쳐 KST 하루 {@link #SOLO_DAILY_CAP}점까지 (반복 파밍 막기),
 * 경기 시간 {@link #MIN_SOLO_SECONDS}초 미만은 0점. 랭크전 · 멀티 방은 상한 없이 순위 점수.
 *
 * <p>차 잠금 (클래스 = 티어): 레벨이 {@link RacingLeagueData#unlockLevel} 이상이거나, 랭크로 오른 적 있는 티어(peak_tier 까지)이거나,
 * F1 은 섬 차고에 레이싱 F1 성능 모델(racing-f1 — 보상 · 운영자 지급)이 있으면 탈 수 있다.
 */
@Service
public class RacingXpService {
    static final int PER_LEVEL = 50;
    /** 순위 없는 혼자 완주 한 판 점수. */
    static final int SOLO_FINISH_POINTS = 3;
    /** 혼자 하기(랭크전 빼고) 하루 경험치 상한 (KST). */
    static final int SOLO_DAILY_CAP = 60;
    /** 이보다 짧은 판은 혼자 경험치 0. */
    static final double MIN_SOLO_SECONDS = 20;

    private final JdbcClient db;
    /** 게임별 경험치 (게임 id kart) 도 같은 트랜잭션에서. 없으면(단위 테스트) 레이싱 경험치만. */
    private GameXpService gameXp;

    public RacingXpService(JdbcClient db) {
        this.db = db;
    }

    /** 시연 (app.racing.demo-unlock): 레벨 · 랭크와 상관없이 모든 클래스(F1 포함)를 탈 수 있다. */
    private boolean demoUnlock;

    @org.springframework.beans.factory.annotation.Value("${app.racing.demo-unlock:false}")
    void setDemoUnlock(boolean on) {
        this.demoUnlock = on;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    /** 순위 → 점수. */
    public static int points(Integer place, boolean finished) {
        if (!finished || place == null || place < 1) return 0;
        return Math.max(0, 11 - place);
    }

    /**
     * 혼자 하기 한 판 점수: 순위가 있으면 순위 점수, 없으면 완주 점수 · 짧은 판 0 · 오늘 남은 상한까지.
     *
     * @param usedToday 오늘(KST) 혼자 하기로 이미 받은 점수
     */
    public static int soloPoints(Integer place, boolean finished, Double seconds, int usedToday) {
        if (!finished || seconds == null || seconds < MIN_SOLO_SECONDS) return 0;
        int base = place != null ? points(place, true) : SOLO_FINISH_POINTS;
        return Math.max(0, Math.min(base, SOLO_DAILY_CAP - usedToday));
    }

    public static int level(int xp) {
        return 1 + xp / PER_LEVEL;
    }

    /** levelBefore 초과 ~ level 이하에서 새로 열린 클래스 (레벨 기준, 화면 알림). */
    public static List<String> newlyUnlocked(int levelBefore, int level) {
        List<String> out = new ArrayList<>();
        for (String t : RacingLeagueData.TIERS) {
            int need = RacingLeagueData.unlockLevel(t);
            if (need > levelBefore && need <= level) out.add(t);
        }
        return out;
    }

    /**
     * 이번 판 점수 · 쌓인 경험치 (결과 응답 · 홈). unlocked = 이 판으로 새로 열린 클래스(없으면 빈 목록),
     * dailyLeft = 혼자 하기 판이면 오늘 더 받을 수 있는 점수 (다른 판은 null).
     */
    public record XpChange(int points, int xpBefore, int xp, int levelBefore, int level, int nextLevelAt, List<String> unlocked, Integer dailyLeft) {
    }

    /**
     * unlocked = 지금 탈 수 있는 클래스 (서버 판정). mastery = 레이싱 영구 숙련 (게임 숙련 kart, 최고 Lv 50 · 2번작업 5단계 장기 목표).
     * 레이싱 레벨(차 잠금용)과 따로 센다.
     */
    public record XpView(int xp, int level, int races, int wins, int levelAt, int nextLevelAt, List<String> unlocked, Mastery mastery) {
    }

    /** 레이싱 영구 숙련: 정상 완주만 쌓이는 kart 숙련 레벨 · 경험치 (nextLevelXp = 최고 레벨이면 null). */
    public record Mastery(int level, int maxLevel, int xp, int levelXp, Integer nextLevelXp) {
    }

    /**
     * 이번 판 점수를 쌓고 게임별 경험치(kart)도 같이 쌓는다. raceId 가 같은 판은 게임 경험치를 두 번 주지 않는다.
     *
     * @param seconds 경기 시간 (미완주 · 모르면 null)
     */
    public XpChange award(UUID playerId, Integer place, boolean finished, UUID raceId, Double seconds) {
        XpChange change = award(playerId, place, finished);
        grantGame(change, playerId, place, finished, raceId, seconds);
        return change;
    }

    /** 이번 판 점수를 쌓는다 (같은 트랜잭션에서 결과 행을 넣는 쪽이 부름). */
    public XpChange award(UUID playerId, Integer place, boolean finished) {
        return add(playerId, points(place, finished), finished && place != null && place == 1, null);
    }

    /**
     * 혼자 하기(기본 레이스 · 아케이드) 한 판: 서버가 검증한 결과로만 부른다 (순위 = 서버 AI 기록, 시간 = 검증한 구간).
     * 하루 상한은 오늘 저장된 혼자 하기 결과의 xp_points 합으로 센다 (플레이어 행을 잠근 같은 트랜잭션).
     */
    public XpChange awardSolo(UUID playerId, Integer place, boolean finished, UUID raceId, Double seconds, Instant now) {
        int used = soloXpToday(playerId, now);
        int pts = soloPoints(place, finished, seconds, used);
        XpChange change = add(playerId, pts, finished && place != null && place == 1, Math.max(0, SOLO_DAILY_CAP - used - pts));
        grantGame(change, playerId, place, finished, raceId, seconds);
        return change;
    }

    /** 이미 정한 점수를 쌓는다 (에이전트 결과 · 가상 경주: RacingAgentResults 가 상한 · 절반을 정함). 같은 트랜잭션에서. */
    public XpChange addPoints(UUID playerId, int pts, boolean win) {
        return add(playerId, Math.max(0, pts), win, null);
    }

    /** 오늘(KST) 혼자 하기(기본 레이스 · 아케이드)로 받은 경험치. */
    public int soloXpToday(UUID playerId, Instant now) {
        OffsetDateTime dayStart = LocalDate.ofInstant(now, RacingLeagueService.KST).atStartOfDay(RacingLeagueService.KST).toInstant().atOffset(ZoneOffset.UTC);
        return db.sql("SELECT COALESCE(SUM(xp_points), 0) FROM racing_results WHERE player_id=? AND created_at >= ? AND mode IN ('record', 'arcade')")
                .params(playerId, dayStart).query(Integer.class).single();
    }

    private void grantGame(XpChange change, UUID playerId, Integer place, boolean finished, UUID raceId, Double seconds) {
        // 완주 = 순위가 있거나 경기 시간이 있는 판 (AI 없는 혼자 판은 순위가 없어도 완주)
        if (gameXp != null && raceId != null)
            gameXp.grant(GameXpService.racing(raceId, playerId, change.points(), place, finished || seconds != null, seconds));
    }

    private XpChange add(UUID playerId, int pts, boolean win, Integer dailyLeft) {
        Integer before = db.sql("SELECT xp FROM racing_xp WHERE player_id = ? FOR UPDATE").param(playerId).query(Integer.class).optional().orElse(0);
        db.sql("""
                INSERT INTO racing_xp(player_id, xp, races, wins, updated_at) VALUES (?, ?, 1, ?, now())
                ON CONFLICT (player_id) DO UPDATE SET xp = racing_xp.xp + EXCLUDED.xp, races = racing_xp.races + 1,
                  wins = racing_xp.wins + EXCLUDED.wins, updated_at = now()
                """).params(playerId, pts, win ? 1 : 0).update();
        int xp = before + pts;
        return new XpChange(pts, before, xp, level(before), level(xp), level(xp) * PER_LEVEL, newlyUnlocked(level(before), level(xp)), dailyLeft);
    }

    public XpView view(UUID playerId) {
        int[] row = db.sql("SELECT xp, races, wins FROM racing_xp WHERE player_id = ?").param(playerId)
                .query((rs, i) -> new int[] { rs.getInt(1), rs.getInt(2), rs.getInt(3) }).optional().orElse(new int[3]);
        int lv = level(row[0]);
        return new XpView(row[0], lv, row[1], row[2], (lv - 1) * PER_LEVEL, lv * PER_LEVEL, unlockedTiers(playerId, row[0]), mastery(playerId));
    }

    /** 레이싱 영구 숙련 (게임 숙련 kart). 게임 경험치 서비스가 없으면(단위 테스트) null. */
    public Mastery mastery(UUID playerId) {
        if (gameXp == null) return null;
        GameXpService.GameProgress kart = gameXp.progress(playerId, GameXpService.RACING_GAME);
        return new Mastery(kart.level(), com.ssafy.seoulisland.game.xp.GameMastery.MAX_LEVEL, kart.xp(), kart.levelXp(), kart.nextLevelXp());
    }

    // --- 차 잠금 --------------------------------------------------------------

    /** 지금 탈 수 있는 클래스 (티어 순서). */
    public List<String> unlockedTiers(UUID playerId) {
        int xp = db.sql("SELECT COALESCE((SELECT xp FROM racing_xp WHERE player_id=?), 0)").param(playerId).query(Integer.class).single();
        return unlockedTiers(playerId, xp);
    }

    private List<String> unlockedTiers(UUID playerId, int xp) {
        if (demoUnlock) return List.copyOf(RacingLeagueData.TIERS);
        String peak = db.sql("SELECT peak_tier FROM racing_profiles WHERE player_id=?").param(playerId).query(String.class).optional().orElse("silver");
        // F1 을 받은 적 있음: 보상함 차 보상(승급 · 운영자 admin:f1) · 섬 차고 F1 차량 · 운영자 성능 모델 지급(operator-vehicle:racing-f1)
        String f1 = VehicleModelService.REWARD_F1;
        boolean ownsF1 = db.sql("""
                SELECT EXISTS(SELECT 1 FROM racing_rewards WHERE player_id=:p AND kind='vehicle' AND ref=:f1)
                    OR EXISTS(SELECT 1 FROM player_vehicle_models WHERE player_id=:p AND model_code=:f1)
                    OR EXISTS(SELECT 1 FROM owned_assets oa JOIN vehicle_instances vi ON vi.owned_asset_id = oa.id
                              WHERE oa.owner_player_id=:p AND oa.lifecycle_status='ACTIVE' AND vi.model_code=:f1)
                """).param("p", playerId).param("f1", f1).query(Boolean.class).single();
        return unlocked(level(xp), peak, ownsF1);
    }

    /** 레벨 · 랭크로 오른 가장 높은 티어 · F1 성능 모델 보유 → 탈 수 있는 클래스 (순수 함수). */
    public static List<String> unlocked(int level, String peakTier, boolean ownsF1) {
        int peak = Math.max(0, RacingLeagueData.TIERS.indexOf(peakTier));
        List<String> out = new ArrayList<>();
        for (int i = 0; i < RacingLeagueData.TIERS.size(); i++) {
            String t = RacingLeagueData.TIERS.get(i);
            if (level >= RacingLeagueData.unlockLevel(t) || i <= peak || ("diamond".equals(t) && ownsF1)) out.add(t);
        }
        return out;
    }

    public boolean isUnlocked(UUID playerId, String tier) {
        return unlockedTiers(playerId).contains(tier);
    }
}
