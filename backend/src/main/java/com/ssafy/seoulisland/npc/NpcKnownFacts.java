package com.ssafy.seoulisland.npc;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** {@code npc_known_facts} 저장소 (설계 14-2 10단계 주민 수첩): 들은 사실 하나 = 한 줄, 같은 사실은 한 번만 */
@Component
class NpcKnownFacts implements NpcFactStore {

    private final JdbcClient db;

    NpcKnownFacts(JdbcClient db) {
        this.db = db;
    }

    @Override
    public Set<String> learn(UUID playerId, String npcCode, Collection<String> factIds) {
        Set<String> added = new LinkedHashSet<>();
        for (String id : new LinkedHashSet<>(factIds)) {
            int n = db.sql("INSERT INTO npc_known_facts (player_id, npc_code, fact_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
                    .params(playerId, npcCode, id).update();
            if (n > 0) {
                added.add(id);
            }
        }
        return added;
    }

    @Override
    public Map<String, Set<String>> known(UUID playerId) {
        Map<String, Set<String>> out = new LinkedHashMap<>();
        db.sql("SELECT npc_code, fact_id FROM npc_known_facts WHERE player_id = ? ORDER BY learned_at, fact_id").param(playerId)
                .query((rs, i) -> Map.entry(rs.getString("npc_code"), rs.getString("fact_id")))
                .list().forEach(e -> out.computeIfAbsent(e.getKey(), k -> new LinkedHashSet<>()).add(e.getValue()));
        return out;
    }
}
