package com.ssafy.seoulisland.demo;

import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 시연 3인 (나현 · 현민 · 종빈) 을 게임 대기실에서 쓰기 위한 작은 표 (2026-11-20 3차).
 * 63빌딩 · 레이싱의 "AI 주민 고르기" 목록 맨 위에 고정하고, 고르면 서버가 대신 뛰는 선수로 넣는다.
 * 다른 서버 역할(레이싱 등)에서도 쓰므로 DB 만 본다 (섬 · DemoTrio 를 부르지 않음).
 * 현민 · 종빈은 계정이 없어 고정 UUID 를 쓴다 (기록 · 보상 · 랭킹에 남지 않는 선수로만 들어간다).
 */
public final class DemoCast {
    private DemoCast() {}

    static final String NAHYUN_LOGIN_ID = com.ssafy.seoulisland.agent.ScriptedCompanionPolicy.NAHYUN_LOGIN_ID;

    /** 고정 목록 한 줄. look: 외형 닉네임 (나현은 null = 게임 기본) */
    public record Member(UUID id, String name, String code, String lookNickname) {}

    /** 현민 · 종빈의 게임 선수 ID (계정 없음, 언제나 같음) */
    public static UUID npcId(String code) {
        return UUID.nameUUIDFromBytes(("demo-npc:" + code).getBytes(StandardCharsets.UTF_8));
    }

    /** 나현 → 현민 → 종빈. 나현 계정을 못 찾으면 나현은 빠진다. */
    public static List<Member> members(JdbcClient db) {
        List<Member> out = new ArrayList<>();
        try {
            db.sql("""
                    SELECT p.id FROM players p
                      JOIN auth_identities ai ON ai.account_id=p.account_id AND ai.provider='LOCAL'
                      JOIN agent_cards c ON c.login_id=ai.provider_subject AND c.enabled
                     WHERE c.login_id=?
                    """).param(NAHYUN_LOGIN_ID).query(UUID.class).optional()
                    .ifPresent(id -> out.add(new Member(id, "나현", "nahyun", null)));
        } catch (RuntimeException ignored) { /* 나현 없이 둘만 */ }
        for (var d : DemoTrio.DEFS) out.add(new Member(npcId(d.code()), d.name(), d.code(), d.lookNickname()));
        return List.copyOf(out);
    }

    public static Optional<Member> find(List<Member> members, UUID id) {
        return members.stream().filter(m -> m.id().equals(id)).findFirst();
    }

    /** 외형 (players.look_json) — 없거나 못 읽으면 null (게임 기본 모습) */
    public static JsonNode look(JdbcClient db, Member m) {
        if (m.lookNickname() == null) return null;
        try {
            String raw = db.sql("SELECT look_json FROM players WHERE nickname=? LIMIT 1").param(m.lookNickname()).query(String.class).optional().orElse(null);
            return raw == null || raw.isBlank() ? null : JsonMapper.builder().build().readTree(raw);
        } catch (RuntimeException e) { return null; }
    }

    /** 목록 맨 위 고정 줄 (화면이 다른 AI 주민 줄과 같이 그림). joined: 이미 방에 들어옴 */
    public static Map<String, Object> pinnedRow(Member m, boolean joined) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", m.id()); out.put("name", m.name()); out.put("distance", null); // 거리 없이 (화면이 거리 칸을 비움)
        out.put("state", joined ? "invited" : "available"); out.put("reason", joined ? "이미 부른 주민이에요" : null);
        out.put("withMe", false); out.put("pinned", true);
        return out;
    }
}
