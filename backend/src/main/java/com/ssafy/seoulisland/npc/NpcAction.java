package com.ssafy.seoulisland.npc;

import java.util.Map;
import java.util.Optional;

/**
 * 버튼 행동 (설계 10-3). 대화창 버튼을 누르면 {@code POST /api/v1/npcs/{code}/act { action, place?, game? }} 로 오고,
 * 서버가 사전조건을 검사한 뒤 실행한다 ({@link NpcChatService#act}). 말로는 행동이 일어나지 않는다 (D5).
 *
 * <p>{@code walk} 는 화면(npcWalker.js)이 받는 걷기 이름이다: go_to 명소까지 걸어감 · ride 내 차에 탐 · follow 따라감 · go_home 제자리로 · end 손 흔들기.
 */
enum NpcAction {
    /** 명소까지 걸어서 같이 (place 필요) */
    GO_WALK("go_to", true),
    /** 내 차 타고 같이 (place 필요 · 섬에 있어야 함) */
    GO_RIDE("ride", true),
    /** 나를 따라와 (섬에 있어야 함) */
    FOLLOW("follow", true),
    /** 같이 놀자 (game 필요 · 놀이 봇 연결은 7단계, 지금은 주민다운 말로 미룬다) */
    PLAY("", true),
    /** 동행을 끝내고 제자리로 */
    GO_BACK("go_home", false),
    /** 대화 마무리 */
    END("end", false);

    final String walk;
    /** 같이 하기 (GPU 대화 모드에서만, D9) */
    final boolean together;

    NpcAction(String walk, boolean together) {
        this.walk = walk;
        this.together = together;
    }

    /** "go_walk" · "GO_WALK" → GO_WALK. 모르면 비어 있음 */
    static Optional<NpcAction> of(String name) {
        if (name == null) {
            return Optional.empty();
        }
        try {
            return Optional.of(valueOf(name.strip().toUpperCase(java.util.Locale.ROOT)));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    /** 대답 이름 (화면 · GA4 npc_action 과 같은 소문자) */
    String wire() {
        return name().toLowerCase(java.util.Locale.ROOT);
    }

    /**
     * 수락 · 거절 대사 (주민 말투, 섬 안의 말만 — 7장). 3단계에서 노트 {@code accept.*} · {@code refuse.*} 로 옮긴다.
     * {place} 는 명소 이름, {game} 은 놀이 이름
     */
    static final Map<String, Map<String, String>> LINES = Map.of(
            "rangi", Map.ofEntries(
                    Map.entry("accept.go_walk", "좋아, {place}까지 같이 걷자. 내가 앞장설게."),
                    Map.entry("accept.go_ride", "네 차 타고 {place}까지? 좋지, 운전 조심해."),
                    Map.entry("accept.follow", "알았어, 따라갈게. 너무 멀리는 말고."),
                    Map.entry("accept.go_back", "그래, 나 다시 광장 지키러 갈게. 오늘 고마웠어."),
                    Map.entry("accept.end", "그래, 다음에 또 이야기하자!"),
                    Map.entry("refuse.resting", "오늘은 좀 피곤해서… 다음에 같이 가자."),
                    Map.entry("refuse.sleepy", "이 밤에? 다들 자는 시간이야. 해 뜨면 같이 가자."),
                    Map.entry("refuse.water", "물가는 싫어. 깊은 물은 진짜 무섭단 말이야."),
                    Map.entry("refuse.play", "{game}? 재밌겠다. 근데 오늘은 광장 볼 일이 남아서, 다음에 꼭 같이 하자."),
                    Map.entry("refuse.busy", "우리 지금 같이 다니는 중이잖아. 다른 데 가려면 여기서 먼저 헤어지자."),
                    Map.entry("refuse.away", "어디 있는 거야? 네가 광장 근처에 있어야 같이 가지."),
                    Map.entry("refuse.nowhere", "거긴 처음 듣는 곳인데. 내가 아는 데로 가자."),
                    Map.entry("refuse.here", "나 계속 여기 있었는데? 걱정 마, 광장은 내가 지킬게.")),
            "mongsil", Map.ofEntries(
                    Map.entry("accept.go_walk", "좋지요~ {place}까지 천천히 같이 가요."),
                    Map.entry("accept.go_ride", "차로 {place}까지요? 무릎이 편하겠네요. 좋지요~"),
                    Map.entry("accept.follow", "그래요, 따라갈게요. 너무 빨리 걷지만 마세요."),
                    Map.entry("accept.go_back", "그럼 저는 가게로 돌아갈게요. 장부가 기다려요."),
                    Map.entry("accept.end", "살펴 가세요, 손님. 또 들러요."),
                    Map.entry("refuse.resting", "아이고, 오늘은 무릎이 영 시원찮네요. 다음에 꼭 같이 가요."),
                    Map.entry("refuse.sleepy", "이 밤중에요? 가게 문 닫았어요. 날 밝으면 다시 오세요."),
                    Map.entry("refuse.water", "물가는 미끄러워서요. 이 무릎으론 안 되겠어요."),
                    Map.entry("refuse.play", "{game} 같이 하자고요? 마음은 고맙지만 오늘은 장부 볼 게 남았어요."),
                    Map.entry("refuse.busy", "지금 손님이랑 같이 다니는 중이잖아요. 여기서 먼저 헤어지고요."),
                    Map.entry("refuse.away", "손님, 어디 계세요? 가까이 오셔야 같이 가지요."),
                    Map.entry("refuse.nowhere", "거긴 저도 처음 듣는 곳이네요. 아는 데로 가요."),
                    Map.entry("refuse.here", "저 계속 여기 있었는데요? 가게는 제가 잘 보고 있어요.")));

    /** 물을 무서워하는 주민 (거절 조건 '물', 1단계는 코드에 둔다 — 3단계에서 people/{code}.json 의 fears) */
    static final java.util.Set<String> FEARS_WATER = java.util.Set.of("rangi", "mongsil");
    /** 물가 놀이 · 명소 */
    static final java.util.Set<String> WATER = java.util.Set.of("fish");

    static String line(String npcCode, String key, String place, String game) {
        String text = LINES.getOrDefault(npcCode, LINES.get("rangi")).getOrDefault(key, "");
        return text.replace("{place}", place == null ? "" : NpcPersonas.PLACES.getOrDefault(place, place))
                .replace("{game}", game == null ? "" : NpcIntent.GAME_NAMES.getOrDefault(game, game));
    }
}
