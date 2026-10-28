package com.ssafy.seoulisland.profile;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 내가 만든 것(그림 초안 · 서바이벌 총 그림 · 카트 서킷) 보관 (V69 player_creations).
 *
 * <p>칸(slot) 단위로 통째로 교체한다. 종류마다 보관 개수가 정해져 있고, 넘치면 가장 오래 고친 것부터 지운다
 * (예전 브라우저 보관함이 최근 20개만 남기던 것과 같다). 같은 플레이어의 저장은 {@code players} 행 잠금으로 줄 세운다.
 */
@Service
public class CreationService {

    /** 종류 → 보관 개수 · 칸 하나 크기 상한. 그림 초안은 PNG data URL 이라 크다. */
    record Kind(int limit, int maxBytes) {
    }

    static final Map<String, Kind> KINDS = Map.of(
            "drawing", new Kind(20, 3 * 1024 * 1024),
            "blaster", new Kind(1, 1024 * 1024),
            "kart-circuit", new Kind(1, 256 * 1024));

    private static final Pattern SLOT = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    private static final int MAX_NAME = 30;

    private final JdbcClient db;
    private final ObjectMapper json;

    public CreationService(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> list(UUID playerId, String kind) {
        Kind k = kind(kind);
        List<Map<String, Object>> items = db.sql("""
                SELECT slot, name, data::text AS data, updated_at FROM player_creations
                WHERE player_id=? AND kind=? ORDER BY updated_at DESC, slot""")
                .params(playerId, kind)
                .query((rs, i) -> item(rs.getString("slot"), rs.getString("name"), rs.getString("data"),
                        rs.getTimestamp("updated_at").toInstant()))
                .list();
        return Map.of("items", items, "limit", k.limit());
    }

    @Transactional
    public Map<String, Object> put(UUID playerId, String kind, String slot, JsonNode body) {
        Kind k = kind(kind);
        slot(slot);
        if (body == null || !body.isObject()) {
            throw invalid("body", "저장 데이터는 JSON 객체여야 합니다.");
        }
        JsonNode nameNode = body.get("name"), data = body.get("data");
        if (nameNode != null && !nameNode.isNull() && !nameNode.isString()) {
            throw invalid("name", "name 은 문자열이어야 합니다.");
        }
        String name = nameNode == null || nameNode.isNull() ? "" : nameNode.asString().strip();
        if (name.length() > MAX_NAME) {
            throw invalid("name", "name 은 %d자까지입니다.".formatted(MAX_NAME));
        }
        if (data == null || !(data.isObject() || data.isArray())) {
            throw invalid("data", "data 는 객체나 배열이어야 합니다.");
        }
        String text = json.writeValueAsString(data);
        if (text.getBytes(StandardCharsets.UTF_8).length > k.maxBytes()) {
            throw invalid("data", "data 가 너무 큽니다 (최대 %dKB).".formatted(k.maxBytes() / 1024));
        }

        // 같은 플레이어의 동시 저장이 개수 상한을 함께 넘지 않게 줄 세운다.
        if (db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").params(playerId).query(UUID.class).optional().isEmpty()) {
            throw ApiV1Exception.notFound();
        }
        var at = db.sql("""
                INSERT INTO player_creations(player_id, kind, slot, name, data, updated_at)
                VALUES(?,?,?,?,?::jsonb,clock_timestamp())
                ON CONFLICT (player_id, kind, slot) DO UPDATE SET name=EXCLUDED.name, data=EXCLUDED.data, updated_at=EXCLUDED.updated_at
                RETURNING updated_at""")
                .params(playerId, kind, slot, name, text)
                .query(java.sql.Timestamp.class).single().toInstant();
        db.sql("""
                DELETE FROM player_creations WHERE player_id=? AND kind=? AND slot IN (
                  SELECT slot FROM player_creations WHERE player_id=? AND kind=?
                  ORDER BY updated_at DESC, slot OFFSET ?)""")
                .params(playerId, kind, playerId, kind, k.limit()).update();
        return item(slot, name, text, at);
    }

    @Transactional
    public void delete(UUID playerId, String kind, String slot) {
        kind(kind);
        slot(slot);
        int deleted = db.sql("DELETE FROM player_creations WHERE player_id=? AND kind=? AND slot=?")
                .params(playerId, kind, slot).update();
        if (deleted == 1 && kind.equals("drawing")) {
            db.sql("""
                    UPDATE player_customization
                    SET base_look=CASE WHEN base_look->>'drawnHair'=? THEN base_look-'drawnHair'-'drawnHairMode' ELSE base_look-'drawnTop'-'drawnTopMode' END,
                        revision=revision+1,updated_at=now()
                    WHERE player_id=? AND (base_look->>'drawnHair'=? OR base_look->>'drawnTop'=?)""")
                    .params(slot, playerId, slot, slot).update();
        }
    }

    private Map<String, Object> item(String slot, String name, String data, java.time.Instant updatedAt) {
        return Map.of("slot", slot, "name", name, "data", json.readTree(data), "updatedAt", updatedAt.toString());
    }

    private static Kind kind(String kind) {
        Kind k = KINDS.get(kind);
        if (k == null) {
            throw invalid("kind", "알 수 없는 종류입니다: " + kind);
        }
        return k;
    }

    private static void slot(String slot) {
        if (slot == null || !SLOT.matcher(slot).matches()) {
            throw invalid("slot", "slot 은 영문·숫자·_- 64자까지입니다.");
        }
    }

    private static ApiV1Exception invalid(String field, String message) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, message, "field", field);
    }
}
