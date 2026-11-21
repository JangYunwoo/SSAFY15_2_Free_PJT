package com.ssafy.seoulisland.demo;

import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;

/**
 * 시연 3인 (나현 · 현민 · 다영) 을 게임 대기실에서 쓰기 위한 작은 표 (2026-11-20 3차).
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

    /**
     * 그 닉네임 플레이어가 섬에서 보이는 그대로의 외형 (기본 생김새 + 입은 옷 · 거래소 작품, CustomizationService.lookOf).
     * 2026-11-20: 예전에는 없는 열(players.look_json)을 읽어 늘 기본 모습이었다. 못 찾거나 못 읽으면 null (게임 기본 모습)
     */
    public static JsonNode look(JdbcClient db, com.ssafy.seoulisland.mvp.CustomizationService customization, String nickname) {
        if (nickname == null) return null;
        var outfit = OUTFITS.get(nickname);
        JsonNode own = null;
        if (customization != null) {
            try {
                UUID id = db.sql(BY_NICKNAME).param(nickname).query(UUID.class).optional().orElse(null);
                own = id == null ? null : customization.lookOf(id);
            } catch (RuntimeException e) { own = null; }
        }
        // 정해 둔 옷이 있는 시연 주민은 그 플레이어 생김새를 못 읽어도(계정 없음 · 캐릭터 안 만듦 · 읽기 실패) 기본 생김새에 그 옷을 입힌다
        if (outfit != null && (own == null || !own.isObject() || own.isEmpty())) own = FALLBACK_BASE.get(nickname);
        return drawable(dress(own, outfit));
    }

    /** 닉네임으로 플레이어 찾기 · 띄어쓰기는 보지 않음 ("MC 종빈" = "MC종빈") */
    public static final String BY_NICKNAME = "SELECT id FROM players WHERE replace(nickname,' ','')=replace(?,' ','') LIMIT 1";
    /** 다영 외형을 가져올 플레이어 = 발표자 (2026-11-22: 다영캉 → MC 종빈으로 닉네임을 바꿈) */
    public static final String DAYOUNG_LOOK = "MC 종빈";

    /** 정해 둔 옷을 입히는 시연 주민의 생김새를 못 읽었을 때 쓰는 기본 생김새 (11-19 사진의 피부 · 머리색) */
    static final Map<String, JsonNode> FALLBACK_BASE = Map.of(DAYOUNG_LOOK, tools.jackson.databind.json.JsonMapper.builder().build().readTree("""
            {"type":"human","gender":"f","skin":"#d9a273","hair":"#5e3a22","fur":"#ffffff","shirt":"#ffffff","pants":"#4a6fa5","ribbon":"#ff8fa3",
             "eyes":"dot","nose":"base","mouth":"small","brows":"none","cheek":"blush","hairStyle":"short"}"""));

    /**
     * 2026-11-21: 그 닉네임 플레이어가 지금 입은 옷이 아니라 정해 둔 옷을 입히는 시연 주민.
     * 다영 = 발표자 플레이어(DAYOUNG_LOOK, 예전 닉네임 다영캉) 의 생김새(피부 · 머리색 · 입 등) + 11-19 옷차림 (흰 큰 리본 · 양갈래 똥머리 · 윙크 · 별 볼 ·
     * 핫핑크 후드집업 · 데님 미니스커트 · 차콜 백팩 · 흰 양말 · 카멜 모카신) · 피부는 갈색 #d9a273 으로 고정. 머리 · 눈 · 볼 아이템은 생김새 값도 같이 바꾼다 (아이템 patch).
     */
    static final Map<String, Map<String, String>> OUTFITS = Map.of(DAYOUNG_LOOK, Map.ofEntries(
            Map.entry("hat", "bow_white_big"), Map.entry("outer", "zipup_hotpink_half"), Map.entry("bottom", "skirt_denim_mini"),
            Map.entry("top", "halter_pinkstripe"), // 11-22: 반집업 안쪽 노란 기본 티 대신 연분홍 줄무늬 나시
            Map.entry("bag", "backpack_charcoal"), Map.entry("socks", "socks_white"), Map.entry("shoes", "shoes_moccasin_camel"),
            Map.entry("hairItem", "hair_buns"), Map.entry("hairStyle", "buns"),
            Map.entry("eyeItem", "eyes_wink"), Map.entry("eyes", "wink"),
            Map.entry("cheekItem", "cheek_star"), Map.entry("cheek", "star"),
            Map.entry("skin", "#d9a273"))); // 11-22: 플레이어 피부가 너무 진해 보여 게임 피부색 중 갈색(character.js SKIN_TONES 마지막)으로
    /** 지금 입은 옷 · 그려 입은 옷 · 거래소 작품을 벗기고 정해 둔 옷을 입힌다 (윗옷은 기본 티셔츠). outfit 이 없으면 그대로 */
    static final List<String> WORN = List.of("top", "bottom", "belt", "onepiece", "knit", "outer", "neckAcc", "hat", "faceAcc", "faceDeco",
            "backAcc", "stocking", "socks", "shoes", "bag", "handAcc", "print", "drawnTop", "drawnTopMode", "drawnHair", "drawnHairMode");
    static JsonNode dress(JsonNode look, Map<String, String> outfit) {
        if (look == null || outfit == null || !(look instanceof tools.jackson.databind.node.ObjectNode base)) return look;
        var out = base.deepCopy();
        WORN.forEach(out::remove);
        outfit.forEach(out::put);
        return out;
    }
    /**
     * 화면이 버리지 않게 (character.js validLook: type · shirt 가 없으면 외형을 버리고 기본 모습으로 그림).
     * 11-22: 정해 둔 옷이 없는 현민(플레이어 "종빈 사토루" 외형 그대로)도 같이 — 예전엔 다영만 채워 줬다
     */
    static JsonNode drawable(JsonNode look) {
        if (!(look instanceof tools.jackson.databind.node.ObjectNode o) || o.isEmpty()) return look;
        if (o.path("type").isString() && o.path("shirt").isString()) return look;
        var out = o.deepCopy();
        if (!out.path("type").isString()) out.put("type", "human");
        if (!out.path("shirt").isString()) out.put("shirt", "#ffffff");
        return out;
    }
    public static JsonNode look(JdbcClient db, com.ssafy.seoulisland.mvp.CustomizationService customization, Member m) {
        return look(db, customization, m.lookNickname());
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
