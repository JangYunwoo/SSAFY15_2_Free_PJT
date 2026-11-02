package com.ssafy.seoulisland.game.title;

import java.util.List;
import java.util.Map;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.season.GameSeasonStandings;
import com.ssafy.seoulisland.game.xp.GameMastery;

/**
 * 게임별 영구 숙련 칭호 문구 (숙련 레벨 10 · 25 · 50, 메인스토리.MD "칭호 예시" 표).
 *
 * <p>표에 없는 게임은 "{게임 이름} 입문자 · 숙련자 · 달인" 으로 정한다. 받은 칭호는 받은 순간의 문구를
 * player_titles.label 에 남기므로 여기 문구를 바꿔도 이미 받은 칭호는 그대로다.
 */
public final class GameTitles {
    /** 게임 id → [Lv 10, Lv 25, Lv 50] 문구 */
    private static final Map<String, List<String>> LABELS = Map.ofEntries(
            Map.entry("fruit", List.of("과일 줍줍이", "과일 바구니 장인", "과수원의 전설")),
            Map.entry("fish", List.of("한강 낚시꾼", "월척 사냥꾼", "낚시왕")),
            Map.entry("chicken", List.of("닭 몰이 견습", "닭장 반장", "전설의 목동")),
            Map.entry("bug", List.of("벌레 잡이", "곤충 탐험가", "곤충 박사")),
            Map.entry("soccer", List.of("골목 선수", "동네 골잡이", "서울의 에이스")),
            Map.entry("duckboat", List.of("한강 초보", "오리배 선장", "물살의 지배자")),
            Map.entry("locks", List.of("자물쇠 탐정", "남산 수색대", "사랑의 열쇠공")),
            Map.entry("catchball", List.of("캐치볼 신입", "고척돔 포수", "철벽 글러브")),
            Map.entry("feed", List.of("먹이 당번", "꼼꼼한 사육사", "동물들의 친구")),
            Map.entry("kart", List.of("초보 운전자", "코너링 장인", "서킷 마스터")),
            Map.entry("karaoke", List.of("노래방 새내기", "탬버린 에이스", "코인노래방 가왕")),
            Map.entry("guide", List.of("길 안내 알바", "광장 안내원", "걸어 다니는 지도")),
            Map.entry("parade", List.of("퍼레이드 꼬마", "축제 기수", "퍼레이드 대장")),
            Map.entry("flight", List.of("연습 조종사", "부기장", "DS1017 기장")),
            Map.entry("fashion", List.of("패션 새내기", "스냅 단골", "성수 패셔니스타")),
            Map.entry("claw", List.of("인형뽑기 초보", "집게 장인", "홍대 뽑기왕")),
            Map.entry("homerun", List.of("동네 타자", "홈런 타자", "잠실의 거포")),
            Map.entry("conductor", List.of("박자 지킴이", "오케스트라 악장", "마에스트로")),
            Map.entry("kpop", List.of("K-팝 연습생", "메인 댄서", "강남 K-팝 스타")),
            Map.entry("factory", List.of("공장 견습생", "라인 반장", "로봇 공장장")),
            Map.entry("garden", List.of("물뿌리개 견습", "정원사", "식물원의 손")),
            Map.entry("stairs", List.of("계단 오르미", "계단 등반가", "63층 정복자")),
            Map.entry("coopbuild", List.of("현장 막내", "든든한 반장", "서울아레나 현장소장")),
            Map.entry("survival", List.of("생존자", "베테랑 생존자", "최후의 1인")),
            Map.entry("survivalcoop", List.of("협동 신입", "든든한 동료", "최강 수비대")),
            Map.entry("battleroyale", List.of("배틀 신병", "전장의 사냥꾼", "최후의 승자")),
            Map.entry("f1", List.of("F1 루키", "포디움 단골", "그랑프리 챔피언")));

    /** 게임 id → 시즌 칭호 문구 (메인스토리.MD "시즌 칭호 예시"). 없으면 "시즌 {게임 이름} 챔피언". */
    private static final Map<String, String> SEASON_LABELS = Map.ofEntries(
            Map.entry("fish", "이번 시즌 월척왕"),
            Map.entry("homerun", "시즌 홈런왕"),
            Map.entry("coopbuild", "시즌 최고 일꾼"),
            Map.entry("soccer", "시즌 득점왕"),
            Map.entry("soccer_match", "시즌 3:3 축구 챔피언"),
            Map.entry("duckboat", "시즌 레이스 챔피언"),
            Map.entry("kart", "시즌 카트 챔피언"),
            Map.entry("survival", "시즌 최후의 생존자"),
            Map.entry("survivalcoop", "시즌 최고 기여자"),
            Map.entry("battleroyale", "시즌 배틀로얄 챔피언"),
            Map.entry("f1", "시즌 F1 월드 챔피언"));

    private GameTitles() {
    }

    /** 칭호 코드: game:&lt;게임 id&gt;:&lt;레벨&gt; */
    public static String code(String gameId, int level) {
        return "game:" + gameId + ":" + level;
    }

    /** 숙련 레벨 칭호 문구 (칭호 레벨이 아니면 null). */
    public static String label(String gameId, int level) {
        int step = GameMastery.MILESTONES.indexOf(level);
        if (step < 0) return null;
        List<String> labels = LABELS.get(gameId);
        if (labels != null) return labels.get(step);
        GameCatalog.Game game = GameCatalog.all().get(gameId);
        String name = game == null ? gameId : game.title();
        return name + " " + List.of("입문자", "숙련자", "달인").get(step);
    }

    /** 시즌 칭호 코드: season:&lt;게임 id&gt;:&lt;시즌&gt;:&lt;champion|top10&gt; */
    public static String seasonCode(String gameId, int season, boolean champion) {
        return "season:" + gameId + ":" + season + ":" + (champion ? "champion" : "top10");
    }

    /** 시즌 칭호 문구: 1위 "S3 이번 시즌 월척왕", 상위 10% "S3 낚시 상위 10%". */
    public static String seasonLabel(String gameId, int season, boolean champion) {
        GameCatalog.Game game = GameCatalog.all().get(gameId);
        String name = game != null ? game.title() : GameSeasonStandings.SEASON_ONLY.getOrDefault(gameId, gameId);
        String body = champion ? SEASON_LABELS.getOrDefault(gameId, "시즌 " + name + " 챔피언") : name + " 상위 10%";
        return "S" + season + " " + body;
    }
}
