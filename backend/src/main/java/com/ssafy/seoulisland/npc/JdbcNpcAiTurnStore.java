package com.ssafy.seoulisland.npc;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
final class JdbcNpcAiTurnStore implements NpcAiTurnStore {
    private final JdbcClient db;

    JdbcNpcAiTurnStore(JdbcClient db) {
        this.db = db;
    }

    @Override
    public void record(UUID playerId, String npcCode, String response) {
        db.sql("INSERT INTO npc_ai_turns(player_id,npc_code,response_hash) VALUES (?,?,?)")
                .params(playerId, npcCode, sha256(response)).update();
    }

    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
