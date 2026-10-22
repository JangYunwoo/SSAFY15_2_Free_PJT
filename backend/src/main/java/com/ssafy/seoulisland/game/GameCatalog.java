package com.ssafy.seoulisland.game;

import java.util.LinkedHashMap;
import java.util.Map;

import com.ssafy.seoulisland.global.error.ApiException;

/**
 * 서울섬 미니게임 목록 (프론트 src/game/minigames/index.js 의 id와 같아야 함)
 * maxCoins: 한 판에 받을 수 있는 벨 상한 (잘못된 요청으로 벨이 부풀지 않게)
 */
public final class GameCatalog {

    public record Game(String id, String title, int maxCoins) {
    }

    private static final Map<String, Game> GAMES = new LinkedHashMap<>();

    static {
        add("fruit", "과일 받기");
        add("fish", "낚시");
        add("chicken", "닭 몰이");
        add("bug", "벌레 잡기");
        add("runner", "해변 달리기");
        add("soccer", "3:3 축구");
        add("duckboat", "오리배 레이스");
        add("locks", "사랑의 자물쇠 찾기");
        add("catchball", "고척돔 캐치볼");
        add("feed", "동물 먹이 주기");
        add("kart", "면허시험장 카트");
        add("karaoke", "코인노래방");
        add("guide", "명동 길 안내");
        add("parade", "지구촌 축제 퍼레이드");
        add("flight", "DS1017 비행기 조종");
        add("fashion", "성수동 스트리트 스냅");
        add("claw", "홍대 인형뽑기");
        add("homerun", "잠실 홈런 더비");
        add("conductor", "예술의전당 지휘자");
        add("kpop", "강남 K-팝 포즈 챌린지");
        add("factory", "가산 로봇 공장");
        add("garden", "서울식물원 물 주기");
        add("stairs", "63빌딩 무한의 계단");
        GAMES.put("survival", new Game("survival", "그림 총 서바이벌", 0));
        GAMES.put("survivalcoop", new Game("survivalcoop", "그림 총 협동 생존", 0));
    }

    private static void add(String id, String title) {
        GAMES.put(id, new Game(id, title, 2000));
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

    /** 처음 한 번만 받는 도장과 보상 벨 */
    public static int stampReward(String stampId) {
        return switch (stampId) {
            case "nightView" -> 50;
            default -> throw ApiException.badRequest("없는 도장이에요: " + stampId);
        };
    }
}
