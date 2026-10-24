package com.ssafy.seoulisland.npc;

import java.util.Optional;

/**
 * 버튼 행동 (설계 10-3). 대화창 버튼을 누르면 {@code POST /api/v1/npcs/{code}/act { action, place?, game? }} 로 오고,
 * 서버가 사전조건을 검사한 뒤 실행한다 ({@link NpcChatService#act}). 말로는 행동이 일어나지 않는다 (D5).
 *
 * 수락 · 거절 대사는 노트 {@code accept.*} · {@code refuse.*} ({@code notes/{code}/act.json}), 주민다운 거절 조건은 {@code people/{code}.json} 의 refuse (3단계).
 *
 * <p>{@code walk} 는 화면(npcWalker.js)이 받는 걷기 이름이다: go_to 명소까지 걸어감 · ride 내 차에 탐 · follow 따라감 · go_home 제자리로 · end 손 흔들기.
 * play 는 섬에서 걷지 않는다 — 누른 사람 화면이 놀이로 들어간다 (섬 알림 없음).
 */
enum NpcAction {
    /** 명소까지 걸어서 같이 (place 필요) */
    GO_WALK("go_to", true),
    /** 내 차 타고 같이 (place 필요 · 섬에 있어야 함) */
    GO_RIDE("ride", true),
    /** 나를 따라와 (섬에 있어야 함) */
    FOLLOW("follow", true),
    /** 같이 놀자 (game 필요). 봇이 있는 놀이({@link NpcChatService#PLAYABLE})만 — 화면이 놀이로 들어가고 주민은 그 놀이의 봇 (설계 12장), 나머지는 주민다운 말로 미룬다 */
    PLAY("play", true),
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
}
