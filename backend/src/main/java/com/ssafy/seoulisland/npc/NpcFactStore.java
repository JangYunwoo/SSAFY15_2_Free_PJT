package com.ssafy.seoulisland.npc;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 주민 수첩 '알게 된 것' (설계 14-2 10단계): 회원 한 명이 주민에게서 들은 사실 id ({@link NpcKnown}).
 * 실제 구현은 {@link NpcKnownFacts} (DB {@code npc_known_facts}), 테스트는 {@link Local} (메모리).
 */
interface NpcFactStore {

    /** 들은 사실을 남긴다 (이미 있으면 그대로). 새로 알게 된 id 만 돌려준다 */
    Set<String> learn(UUID playerId, String npcCode, Collection<String> factIds);

    /** 이 회원이 주민마다 알게 된 사실 id (알게 된 차례) */
    Map<String, Set<String>> known(UUID playerId);

    /** 메모리에 두는 수첩 (테스트 · DB 없는 실행) */
    final class Local implements NpcFactStore {
        final Map<String, Set<String>> rows = new ConcurrentHashMap<>();

        @Override
        public Set<String> learn(UUID playerId, String npcCode, Collection<String> factIds) {
            Set<String> mine = rows.computeIfAbsent(playerId + ":" + npcCode, k -> java.util.Collections.synchronizedSet(new LinkedHashSet<>()));
            Set<String> added = new LinkedHashSet<>();
            for (String id : factIds) {
                if (mine.add(id)) {
                    added.add(id);
                }
            }
            return added;
        }

        @Override
        public Map<String, Set<String>> known(UUID playerId) {
            Map<String, Set<String>> out = new LinkedHashMap<>();
            rows.forEach((k, v) -> {
                if (k.startsWith(playerId + ":")) {
                    out.put(k.substring(k.indexOf(':') + 1), Set.copyOf(v));
                }
            });
            return out;
        }
    }
}
