package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** {@code npc_memories} 저장소. 사실은 줄바꿈으로 이어 한 칸에 둔다 (사실 안의 줄바꿈은 저장 전에 지운다) */
@Component
class NpcMemories implements NpcMemoryStore {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(NpcMemories.class);

    /** 이만큼 말을 안 걸면 기억을 지운다 */
    static final int KEEP_DAYS = 90;

    private final JdbcClient db;

    NpcMemories(JdbcClient db) {
        this.db = db;
    }

    @Override
    public Memory load(UUID playerId, String npcCode) {
        return db.sql("SELECT facts, talks, last_talked_at FROM npc_memories WHERE player_id = ? AND npc_code = ?")
                .params(playerId, npcCode)
                .query((rs, i) -> new Memory(split(rs.getString("facts")), rs.getInt("talks"),
                        rs.getTimestamp("last_talked_at").toInstant()))
                .optional().orElse(Memory.NONE);
    }

    @Override
    @Transactional
    public void remember(UUID playerId, String npcCode, String fact) {
        List<String> facts = new ArrayList<>(db.sql("SELECT facts FROM npc_memories WHERE player_id = ? AND npc_code = ? FOR UPDATE")
                .params(playerId, npcCode).query(String.class).optional().map(NpcMemories::split).orElse(List.of()));
        String f = fact == null ? "" : fact.replaceAll("\\s+", " ").strip();
        if (!f.isEmpty() && !facts.contains(f)) {
            facts.add(f);
        }
        String joined = String.join("\n", facts.subList(Math.max(0, facts.size() - MAX_FACTS), facts.size()));
        db.sql("""
                INSERT INTO npc_memories (player_id, npc_code, facts, talks, last_talked_at) VALUES (?, ?, ?, 1, now())
                ON CONFLICT (player_id, npc_code)
                DO UPDATE SET facts = EXCLUDED.facts, last_talked_at = now(),
                    talks = npc_memories.talks + CASE WHEN npc_memories.last_talked_at < now() - INTERVAL '30 minutes' THEN 1 ELSE 0 END""")
                .params(playerId, npcCode, joined).update();
    }

    /** 오래 말이 없는 기억 지우기 (하루 한 번) */
    @Scheduled(fixedDelay = 24 * 60 * 60 * 1000L, initialDelay = 60 * 60 * 1000L)
    void forgetOld() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "npc-memories-forget", this::forgetOldNow);
    }

    void forgetOldNow() {
        int n = db.sql("DELETE FROM npc_memories WHERE last_talked_at < ?")
                .param(java.sql.Timestamp.from(Instant.now().minus(KEEP_DAYS, ChronoUnit.DAYS))).update();
        if (n > 0) {
            log.info("오래된 NPC 기억 {}개 지움 ({}일 넘게 대화 없음)", n, KEEP_DAYS);
        }
    }

    private static List<String> split(String facts) {
        return facts == null || facts.isBlank() ? List.of() : Arrays.stream(facts.split("\n")).filter(s -> !s.isBlank()).toList();
    }
}
