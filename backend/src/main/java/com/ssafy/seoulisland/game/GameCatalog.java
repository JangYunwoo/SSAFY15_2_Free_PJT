package com.ssafy.seoulisland.game;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.ssafy.seoulisland.global.error.ApiException;

/**
 * 동글스울 미니게임 목록 (프론트 src/game/minigames/index.js 의 id와 같아야 함)
 * maxCoins: 한 판에 받을 수 있는 냥 상한 (잘못된 요청으로 냥이 부풀지 않게)
 *
 * <h2>판 검증 규칙 (S9, docs/designs/server-scale-and-admin.md D-4)</h2>
 * 섬 미니게임(혼자 · 화면에서 도는 21개)은 {@code POST /api/v1/games/{id}/start} 로 받은 티켓과 함께 결과를 낸다.
 * <ul>
 *   <li>{@code minSeconds}: 티켓을 받은 뒤 이만큼 안 지났으면 거절. 시간이 정해져 있고 일찍 끝나지 않는 게임
 *       (하트 없음 · 다 찾으면 끝 같은 조건 없음)만 제한시간의 80%, 나머지는 카운트다운(3.2초)보다 짧은 3초.</li>
 *   <li>점수 상한 = {@code burst + perSecond × 지난 서버 초}. 지난 시간에는 카운트다운 · 로비 · 보내는 시간이 들어가
 *       실제 놀이 시간보다 길다 (그만큼 너그러움). burst 는 끝날 때 한 번 받는 보너스(남은 시간 · 도착 · 승리)를 덮는다.</li>
 * </ul>
 * 값을 정한 방법: 운영 DB 에 서버가 받은 점수가 없어(회원 점수는 지금까지 화면이 프로필에 적기만 했다) 분포 대신
 * 각 게임 코드의 점수 규칙(한 번에 얻는 최고 점수 × 가장 빠른 등장 간격, 콤보 최대)으로 "이론상 최고"를 잡고
 * 그 1.5~2배로 정했다. 정상 최고 기록이 거절되면 안 되므로 의심스러우면 크게 잡았다 — 거절 지표
 * {@code game.submit.rejected{game,reason}} 가 0 이 아닌 게임은 실제 분포를 보고 다시 맞춘다.
 *
 * <h2>코인 공식</h2>
 * 화면은 지금까지 {@code coins = this.coins?.() ?? this.score} 를 보냈다 (base.js finish). 21개 게임 중 coins() 를
 * 따로 정한 게임이 없으므로(서바이벌만 0, 이 표 밖) 서버 공식은 {@code min(점수, maxCoins)} 하나다 — {@link #coinsFor}.
 * 화면이 보낸 coins 는 쓰지 않는다. 그 뒤 하루 게임 보상 한도(DailyGameRewardCap)로 한 번 더 줄인다.
 */
public final class GameCatalog {

    /**
     * @param tier        콘텐츠 등급 (C/B/A, 메인스토리.MD "콘텐츠 등급") — 메인 차수를 끝내야 자유 이용
     * @param solo        섬 미니게임 티켓으로 제출하는 혼자 게임인지 (멀티 · 별도 경로 게임은 false)
     * @param minSeconds  티켓 뒤 최소 시간 (초)
     * @param perSecond   지난 서버 1초당 받을 수 있는 최고 점수
     * @param burst       끝날 때 한 번에 받는 보너스까지 덮는 덤
     */
    public record Game(String id, String title, ContentTier tier, int maxCoins, boolean solo, int minSeconds, int perSecond, int burst) {
        /** 지난 시간(초) 동안 낼 수 있는 가장 높은 점수 */
        public long maxScore(double elapsedSeconds) {
            return burst + (long) Math.ceil(perSecond * Math.max(0, elapsedSeconds));
        }
    }

    private static final Map<String, Game> GAMES = new LinkedHashMap<>();

    /**
     * 손 · 몸 인식(MediaPipe)으로도 할 수 있는 섬 미니게임 (프론트 src/game/cameraGames.js 의 CAMERA_GAMES 와 같아야 함).
     * 이 게임을 MEDIAPIPE 입력으로 시작한 판은 냥 ×{@link #CAMERA_BONUS}. (메인 스토리 '미니게임' 미션(TRY_MINIGAME)은 이 중 유나의 kpop 만 인정한다 · StoryProgressionService)
     * 고척돔 캐치볼(catchball)은 지금 수비왕(fielding)으로 바뀌어 카메라가 없다.
     */
    public static final List<String> CAMERA_GAMES = List.of("fruit", "fish", "duckboat", "claw", "homerun", "conductor", "kpop", "parade", "factory", "garden");
    /** 손 인식 보상 배수: 한 판 공식 냥(min(점수, maxCoins))에 곱한 뒤 하루 게임 보상 한도로 줄인다 (한도는 그대로). */
    public static final int CAMERA_BONUS = 4;

    public static boolean cameraGame(String id) {
        return id != null && CAMERA_GAMES.contains(id);
    }

    /** MEDIAPIPE 로 시작한 카메라 게임 판이면 ×4, 아니면 그대로 */
    public static long rewardFor(String id, int score, String inputMode) {
        int formula = coinsFor(id, score);
        return "MEDIAPIPE".equals(inputMode) && cameraGame(id) ? (long) formula * CAMERA_BONUS : formula;
    }

    static {
        solo("fruit", "과일 받기", ContentTier.C, 3, 30, 20);
        solo("fish", "낚시", ContentTier.C, 60, 20, 60);
        solo("chicken", "닭 몰이", ContentTier.C, 3, 10, 150);
        solo("bug", "벌레 잡기", ContentTier.C, 32, 20, 10);
        solo("soccer", "3:3 축구", ContentTier.B, 72, 8, 60);
        solo("duckboat", "오리배 레이스", ContentTier.B, 3, 4, 150);
        solo("locks", "사랑의 자물쇠 찾기", ContentTier.C, 3, 25, 150);
        solo("catchball", "고척돔 캐치볼", ContentTier.C, 3, 25, 40);
        solo("feed", "동물 먹이 주기", ContentTier.C, 3, 40, 40);
        add("kart", "면허시험장 카트", ContentTier.B);
        solo("karaoke", "코인노래방", ContentTier.C, 3, 25, 20);
        solo("guide", "광장 안내소 길 안내", ContentTier.C, 3, 30, 40);
        solo("parade", "지구촌 축제 퍼레이드", ContentTier.C, 3, 20, 40);
        solo("flight", "DS1017 비행기 조종", ContentTier.C, 3, 10, 160);
        solo("fashion", "성수동 스트리트 스냅", ContentTier.C, 3, 25, 50);
        solo("claw", "홍대 인형뽑기", ContentTier.C, 3, 10, 400);
        solo("homerun", "잠실 홈런 더비", ContentTier.C, 3, 40, 300);
        solo("conductor", "예술의전당 지휘자", ContentTier.C, 48, 20, 20);
        solo("kpop", "강남 K-팝 포즈 챌린지", ContentTier.C, 3, 30, 40);
        solo("factory", "가산 로봇 공장", ContentTier.C, 3, 30, 40);
        solo("garden", "서울식물원 물 주기", ContentTier.C, 3, 30, 40);
        solo("stairs", "63빌딩 무한의 계단", ContentTier.C, 3, 10, 240);
        GAMES.put("construction", new Game("construction", "서울아레나 싱글 건설", ContentTier.A, 450, true, 20, 0, 450));
        // 협동 건설(멀티): 숙련 · 시즌 표에만 (티켓 없음, CoopXp 가 서버 판 결과로 쌓음)
        GAMES.put("coopbuild", new Game("coopbuild", "서울아레나 협동 건설", ContentTier.A, 0, false, 0, 0, 0));
        GAMES.put("survival", new Game("survival", "그림 총 서바이벌", ContentTier.A, 0, false, 0, 0, 0));
        GAMES.put("survivalcoop", new Game("survivalcoop", "그림 총 협동 생존", ContentTier.A, 0, false, 0, 0, 0));
        // 공통 숙련 · 시즌 표에만 쓰는 멀티 게임 (티켓 없음, 서버 경기 결과로 쌓임)
        GAMES.put("battleroyale", new Game("battleroyale", "그림 총 배틀로얄", ContentTier.A, 0, false, 0, 0, 0));
        // F1 그랑프리: 서버 인정 결과(f1_race_results)로만 숙련 · 시즌이 쌓인다 (F1RaceXp, 3번작업-추가할일 2장)
        GAMES.put("f1", new Game("f1", "F1 그랑프리", ContentTier.A, 0, false, 0, 0, 0));
    }

    /** 섬 혼자 미니게임: (id, 이름, 등급, 최소 초, 초당 점수, 덤). 근거는 클래스 설명 · 설계 문서 S9 표. */
    private static void solo(String id, String title, ContentTier tier, int minSeconds, int perSecond, int burst) {
        GAMES.put(id, new Game(id, title, tier, 2000, true, minSeconds, perSecond, burst));
    }

    /** 티켓 없이 따로 기록되는 옛 게임 (카트: 레이싱 리그로 옮겨 감) */
    private static void add(String id, String title, ContentTier tier) {
        GAMES.put(id, new Game(id, title, tier, 2000, false, 0, 0, 0));
    }

    /** 서버 코인 공식: 화면의 {@code coins = score} 와 같고 한 판 상한 maxCoins. 화면이 보낸 coins 는 무시한다. */
    public static int coinsFor(String id, int score) {
        Game game = get(id);
        return Math.max(0, Math.min(score, game.maxCoins()));
    }

    private GameCatalog() {
    }

    public static Game get(String id) {
        Game game = GAMES.get(id);
        if (game == null) {
            throw ApiException.badRequest("없는 미니게임이에요: " + id);
        }
        return game;
    }

    public static Map<String, Game> all() {
        return GAMES;
    }
}
