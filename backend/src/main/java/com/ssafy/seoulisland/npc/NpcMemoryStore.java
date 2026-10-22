package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * 회원별 NPC 기억 (몇 번째 만남 · 마지막 대화 · 기억할 사실 최근 몇 개). 실제 구현은 {@link NpcMemories},
 * 테스트는 메모리에 둔다. 조회와 저장은 항상 회원 하나 · NPC 하나 범위로만 한다.
 */
interface NpcMemoryStore {

    /** 저장할 사실 수. 넘으면 오래된 것부터 버린다 */
    int MAX_FACTS = 5;

    /** 이 안에 다시 말하면 같은 만남으로 본다 (NpcMemories SQL 의 30 minutes 와 같음) */
    java.time.Duration SAME_MEETING = java.time.Duration.ofMinutes(30);

    /** 기억. 처음 만나면 talks 0 · lastTalkedAt null */
    record Memory(List<String> facts, int talks, Instant lastTalkedAt) {
        static final Memory NONE = new Memory(List.of(), 0, null);
    }

    Memory load(UUID playerId, String npcCode);

    /** 대화를 기록한다 (30분 넘게 쉬었다 다시 오면 만남 수 +1). fact 가 비어 있지 않으면 최근 사실에 더한다 (같은 사실은 다시 더하지 않음) */
    void remember(UUID playerId, String npcCode, String fact);
}
