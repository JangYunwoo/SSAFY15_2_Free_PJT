package com.ssafy.seoulisland.agent;

import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.island.Island;

/**
 * 대화 상대 찾기 (2026-11-07 터미널 2 §9): 상대는 닉네임 문자열이 아니라 플레이어 ID 로 잇는다.
 *
 * <p>실행기는 섬 채팅에서 받은 보낸 사람 id(섬 공개 번호)를 {@code speakerId} 로 보낸다. 서버는 그것을 섬 메모리에서 플레이어 ID 로 바꾼다
 * (UUID 를 그대로 보내도 된다). id 가 없을 때만 예전처럼 닉네임으로 찾는다 — 닉네임은 바뀌거나 비슷할 수 있어서 마지막 수단이다.
 */
@Component
public class AgentCounterparts {

    private final JdbcClient db;
    private final ObjectProvider<Island> island;

    public AgentCounterparts(JdbcClient db, ObjectProvider<Island> island) {
        this.db = db;
        this.island = island;
    }

    /** 플레이어 ID 와 어떻게 찾았는지 (id · publicId · nickname · none) */
    public record Found(UUID playerId, String linkedBy) {
    }

    public Found find(String speakerId, String nickname) {
        if (speakerId != null && !speakerId.isBlank()) {
            String id = speakerId.strip();
            UUID uuid = uuidOrNull(id);
            if (uuid != null) {
                boolean exists = db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE id=?)").param(uuid).query(Boolean.class).single();
                if (exists) return new Found(uuid, "id");
            } else {
                Island live = island.getIfAvailable();
                UUID byPublic = live == null ? null : live.playerIdByPublicId(id);
                if (byPublic != null) return new Found(byPublic, "publicId");
            }
        }
        if (nickname == null || nickname.isBlank()) return new Found(null, "none");
        UUID byName = db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(nickname.strip()).query(UUID.class).optional().orElse(null);
        return new Found(byName, byName == null ? "none" : "nickname");
    }

    public UUID idOf(String speakerId, String nickname) {
        return find(speakerId, nickname).playerId();
    }

    static UUID uuidOrNull(String s) {
        try {
            return s.length() == 36 ? UUID.fromString(s) : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
