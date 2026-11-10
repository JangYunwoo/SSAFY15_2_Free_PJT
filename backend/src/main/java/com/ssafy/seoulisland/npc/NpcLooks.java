package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.storage.ObjectStorage;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 내 화면에서만 주민 꾸미기 (설계 npc-life-companion 14-3, DB {@code npc_looks}).
 *
 * <p>회원 한 명이 주민마다 몸(내 그린 탈것 중 앞모습 캐릭터) · 별명을 고른다. 그 회원에게만 돌려주고 섬에는 알리지 않는다.
 * <ul>
 *   <li>탈것은 서버가 확인한다: 내 것 · 안 지운 것 · 앞모습 캐릭터(저장 문서 version 2 · kind inflate · view front). 남의 것 · 없는 것은 같은 404</li>
 *   <li>별명은 앞뒤 공백을 떼고 1~12자 · 줄바꿈 같은 제어 글자 없음 · 세계관 막음 말(NPC · AI …, {@link NpcGuard}) 없음 — 주민이 별명을 소리 내 부르기 때문</li>
 *   <li>처음 별명을 붙이면 주민이 한 번 반응한다 (노트 {@code button.nickname}, {@code {nick}} 자리표시). 미리 만든 목소리는 없다</li>
 *   <li>별명 · 몸은 화면 글자 · 그림만 바꾼다. 주민 대사 · 노트 · 목소리 · LLM 은 원래 이름 그대로</li>
 * </ul>
 */
@Service
public class NpcLooks {

    /** 별명 최대 글자 수 (화면 이름표에 원래 이름과 같이 들어가는 길이) */
    public static final int NICK_MAX = 12;
    /** 앞모습 캐릭터 저장 문서 판 (drawing3d meshDoc INFLATE_VERSION) */
    static final int CHARACTER_VERSION = 2;

    private final JdbcClient db;
    private final JsonMapper json;
    private final ObjectStorage storage;
    private final Duration previewTtl;

    NpcLooks(JdbcClient db, JsonMapper json, ObjectStorage storage, @Value("${app.storage.preview-url-ttl:5m}") Duration previewTtl) {
        this.db = db;
        this.json = json;
        this.storage = storage;
        this.previewTtl = previewTtl;
    }

    /** PUT 본문: vehicleId · nickname 둘 다 비면 [원래대로] 와 같다 */
    public record LookRequest(UUID vehicleId, String nickname) {
    }

    /** 주민 하나 꾸밈. vehicleRevision: 몸 탈것의 꾸미기 revision (바뀌면 화면이 다시 받음) */
    public record Look(String code, UUID vehicleId, Long vehicleRevision, String nickname) {
    }

    /** 처음 별명을 붙였을 때 주민 한마디 (없으면 null) */
    public record Reaction(String speech, String emotion) {
    }

    public record SaveReply(Look look, Reaction reaction) {
    }

    /** 별명 다듬기: 앞뒤 공백 떼기 · 빈 글이면 null. 1~12자 · 제어 글자 · 세계관 막음 말이면 400 INVALID_NPC_NICKNAME */
    static String nickname(String raw) {
        if (raw == null) {
            return null;
        }
        String nick = raw.strip();
        if (nick.isEmpty()) {
            return null;
        }
        int length = nick.codePointCount(0, nick.length());
        if (length > NICK_MAX) {
            throw badNick("별명은 " + NICK_MAX + "자까지예요.");
        }
        if (nick.codePoints().anyMatch(c -> Character.isISOControl(c) || Character.getType(c) == Character.LINE_SEPARATOR
                || Character.getType(c) == Character.PARAGRAPH_SEPARATOR) || nick.contains("{") || nick.contains("}")) {
            throw badNick("별명에 쓸 수 없는 글자가 있어요.");
        }
        if (!NpcGuard.blocked("", nick).isEmpty()) {
            throw badNick("섬에서 쓰지 않는 말이에요. 다른 별명을 지어 주세요.");
        }
        return nick;
    }

    private static ApiProblem badNick(String message) {
        return new ApiProblem(400, "INVALID_NPC_NICKNAME", message);
    }

    /** 저장 문서가 앞모습 캐릭터인지 (바퀴 없이 몸이 탈것, drawing3d chassis.frontLayout) */
    static boolean character(JsonNode mesh) {
        return mesh != null && mesh.path("version").asInt() == CHARACTER_VERSION
                && "inflate".equals(mesh.path("kind").asString("")) && "front".equals(mesh.path("view").asString(""));
    }

    private static String requireNpc(String code) {
        if (code == null || !NpcPeople.CODES.contains(code)) {
            throw new ApiProblem(404, "NPC_NOT_FOUND", "그런 NPC 는 없어요.");
        }
        return code;
    }

    /** 내 꾸밈 전부 (꾸민 게 있는 주민만). 지운 탈것은 몸이 빠진다 */
    @Transactional(readOnly = true)
    public List<Look> mine(UUID player) {
        return db.sql("""
                SELECT l.npc_code, l.nickname, d.id AS vehicle_id, d.revision
                FROM npc_looks l
                LEFT JOIN drawn_vehicles d ON d.id = l.vehicle_id AND d.owner_player_id = l.player_id AND d.deleted_at IS NULL AND d.vehicle_type = 'CAR'
                WHERE l.player_id = ? AND (l.nickname IS NOT NULL OR d.id IS NOT NULL)
                ORDER BY l.npc_code""").param(player)
                .query((rs, i) -> new Look(rs.getString("npc_code"), rs.getObject("vehicle_id", UUID.class),
                        rs.getObject("vehicle_id") == null ? null : rs.getLong("revision"), rs.getString("nickname")))
                .list()
                .stream().filter(l -> NpcPeople.CODES.contains(l.code())).toList();
    }

    /** 주민 몸으로 고를 수 있는 내 탈것 (앞모습 캐릭터만, 최근 것부터): { id, name, revision, thumbUrl(원본 그림), colors } */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> vehicles(UUID player) {
        List<Map<String, Object>> out = new ArrayList<>();
        db.sql("""
                SELECT d.id, d.name, d.revision, d.mesh_json::text AS mesh, d.look_json::text AS look, u.storage_key, u.purged_at
                FROM drawn_vehicles d LEFT JOIN uploaded_files u ON u.id = d.source_file_id
                WHERE d.owner_player_id = ? AND d.deleted_at IS NULL AND d.vehicle_type = 'CAR' -- 보트는 NPC 가 도로에서 못 탐
                ORDER BY d.created_at DESC""").param(player)
                .query((rs, i) -> {
                    JsonNode mesh = json.readTree(rs.getString("mesh"));
                    if (!character(mesh)) {
                        return null;
                    }
                    Map<String, Object> v = new LinkedHashMap<>();
                    v.put("id", rs.getObject("id", UUID.class));
                    v.put("name", rs.getString("name"));
                    v.put("revision", rs.getLong("revision"));
                    String key = rs.getObject("purged_at") == null ? rs.getString("storage_key") : null;
                    v.put("thumbUrl", key == null ? null : thumb(key));
                    List<String> colors = new ArrayList<>();
                    for (var e : json.readTree(rs.getString("look")).path("regions").properties()) {
                        colors.add(e.getValue().asString());
                    }
                    v.put("colors", colors);
                    return v;
                }).list().forEach(v -> {
                    if (v != null) {
                        out.add(v);
                    }
                });
        return out;
    }

    private String thumb(String key) {
        try {
            return storage.presignDownload(key, previewTtl).toString();
        } catch (RuntimeException e) {
            return null; // 그림 주소를 못 만들면 색 견본만
        }
    }

    /** 몸 · 별명 저장 (둘 다 비면 [원래대로]). 처음 별명이면 주민 반응 한마디 */
    @Transactional
    public SaveReply save(UUID player, String code, LookRequest req) {
        requireNpc(code);
        String nick = nickname(req == null ? null : req.nickname());
        UUID vehicle = req == null ? null : req.vehicleId();
        Long revision = null;
        if (vehicle != null) {
            var row = db.sql("SELECT mesh_json::text AS mesh, revision FROM drawn_vehicles WHERE id = ? AND owner_player_id = ? AND deleted_at IS NULL AND vehicle_type = 'CAR'")
                    .params(vehicle, player)
                    .query((rs, i) -> Map.entry(rs.getString("mesh"), rs.getLong("revision"))).optional()
                    .orElseThrow(() -> new ApiProblem(404, "DRAWN_VEHICLE_NOT_FOUND", "탈것을 찾을 수 없어요. 지워졌을 수 있어요."));
            if (!character(json.readTree(row.getKey()))) {
                throw new ApiProblem(400, "NPC_LOOK_NOT_CHARACTER", "앞모습으로 그린 캐릭터 탈것만 주민 몸으로 쓸 수 있어요.");
            }
            revision = row.getValue();
        }
        boolean named = db.sql("SELECT named_at IS NOT NULL FROM npc_looks WHERE player_id = ? AND npc_code = ? FOR UPDATE")
                .params(player, code).query(Boolean.class).optional().orElse(false);
        db.sql("""
                INSERT INTO npc_looks (player_id, npc_code, vehicle_id, nickname, named_at, updated_at)
                VALUES (?, ?, ?, ?, CASE WHEN ? THEN now() END, now())
                ON CONFLICT (player_id, npc_code) DO UPDATE SET vehicle_id = EXCLUDED.vehicle_id, nickname = EXCLUDED.nickname,
                    named_at = COALESCE(npc_looks.named_at, EXCLUDED.named_at), updated_at = now()""")
                .params(player, code, vehicle, nick, nick != null).update();
        Reaction reaction = nick != null && !named ? reaction(code, nick) : null;
        return new SaveReply(new Look(code, vehicle, revision, nick), reaction);
    }

    /** [원래대로]: 몸 · 별명을 지운다 (처음 별명 반응을 했는지는 남김) */
    @Transactional
    public void reset(UUID player, String code) {
        requireNpc(code);
        db.sql("UPDATE npc_looks SET vehicle_id = NULL, nickname = NULL, updated_at = now() WHERE player_id = ? AND npc_code = ?")
                .params(player, code).update();
    }

    /** 처음 별명 반응: 주민 노트 button.nickname (없으면 공통 한 줄) — {nick} 을 별명으로 */
    static Reaction reaction(String code, String nick) {
        NpcNotes.Pick p = NpcNotes.line(code, "button.nickname", List.of(), Map.of());
        String text = p == null ? "‘{nick}’, 나를 그렇게 불러 줄 거야? 좋아!" : p.reply().text();
        return new Reaction(text.replace("{nick}", nick), p == null ? "happy" : p.reply().emotion());
    }
}
