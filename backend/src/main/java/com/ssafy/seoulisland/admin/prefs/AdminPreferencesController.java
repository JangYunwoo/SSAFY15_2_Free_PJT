package com.ssafy.seoulisland.admin.prefs;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 개인 화면 설정 (작업지시 6번 "내비게이션 개인화"). 관리자마다 따로 자동 저장, 초기화는 삭제.
 *
 * <ul>
 *   <li>GET    /api/v1/admin/me/preferences → { prefs, updatedAt } (없으면 prefs = {})</li>
 *   <li>PUT    /api/v1/admin/me/preferences { prefs } → 저장 (알려진 칸만 · 16KB 이하)</li>
 *   <li>DELETE /api/v1/admin/me/preferences → 초기화</li>
 * </ul>
 * 칸: collapsed(bool) · side(left|right) · width(160~360) · groupOrder[id] · tabOrder{group:[id]} · pinned[id].
 * 메뉴 id 자체는 화면(adminNav.js)이 정하므로 서버는 모양(영문 소문자 · 숫자 · '-', 40자)만 본다. 모르는 칸은 버린다.
 */
@RestController
public class AdminPreferencesController {

    static final Set<String> KEYS = Set.of("collapsed", "side", "width", "groupOrder", "tabOrder", "pinned");
    static final int MAX_IDS = 80;
    static final int MAX_BYTES = 16_384;
    static final Pattern ID = Pattern.compile("[a-z][a-z0-9-]{0,39}");

    private final JdbcClient db;
    private final AdminGuard admins;
    private final AdminAuditLog audit;
    private final JsonMapper json;

    public AdminPreferencesController(JdbcClient db, AdminGuard admins, AdminAuditLog audit, JsonMapper json) {
        this.db = db;
        this.admins = admins;
        this.audit = audit;
        this.json = json;
    }

    public record Body(Map<String, Object> prefs) {
    }

    @GetMapping("/api/v1/admin/me/preferences")
    public Map<String, Object> get(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("prefs", Map.of());
        out.put("updatedAt", null);
        db.sql("SELECT prefs::text, updated_at FROM admin_preferences WHERE admin_player_id=?").param(me.playerId())
                .query((rs, i) -> {
                    out.put("prefs", json.readValue(rs.getString(1), Map.class));
                    out.put("updatedAt", rs.getTimestamp(2).toInstant());
                    return 1;
                }).optional();
        return out;
    }

    @AdminWrite("ADMIN_PREFS_SAVE")
    @PutMapping("/api/v1/admin/me/preferences")
    public Map<String, Object> save(@CurrentPlayer PlayerPrincipal me, @RequestBody Body body) {
        admins.require(me.accountId());
        Map<String, Object> prefs = clean(body == null ? null : body.prefs());
        String text = json.writeValueAsString(prefs);
        if (text.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > MAX_BYTES) throw bad("설정이 너무 큽니다.");
        db.sql("""
                INSERT INTO admin_preferences(admin_player_id, prefs, updated_at) VALUES (?, CAST(? AS jsonb), now())
                ON CONFLICT (admin_player_id) DO UPDATE SET prefs = EXCLUDED.prefs, updated_at = now()
                """).params(me.playerId(), text).update();
        audit.record(me.playerId(), "ADMIN_PREFS_SAVE", "ADMIN", me.playerId(), "메뉴 설정 자동 저장", Map.of("keys", List.copyOf(prefs.keySet())));
        return Map.of("prefs", prefs, "saved", true);
    }

    @AdminWrite("ADMIN_PREFS_RESET")
    @DeleteMapping("/api/v1/admin/me/preferences")
    public Map<String, Object> reset(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        int n = db.sql("DELETE FROM admin_preferences WHERE admin_player_id=?").param(me.playerId()).update();
        audit.record(me.playerId(), "ADMIN_PREFS_RESET", "ADMIN", me.playerId(), "메뉴 설정 초기화", Map.of("existed", n > 0));
        return Map.of("reset", true);
    }

    private static ApiV1Exception bad(String message) {
        return ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, message, "field", "prefs");
    }

    /** 알려진 칸만 남기고 모양을 검사한다 (옛 · 새 화면이 섞여도 깨지지 않게 모르는 칸은 버림) */
    static Map<String, Object> clean(Map<String, Object> raw) {
        if (raw == null) throw bad("prefs 가 필요합니다.");
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : raw.entrySet()) {
            Object v = e.getValue();
            if (!KEYS.contains(e.getKey()) || v == null) continue;
            switch (e.getKey()) {
                case "collapsed" -> {
                    if (!(v instanceof Boolean)) throw bad("collapsed 는 참/거짓입니다.");
                    out.put("collapsed", v);
                }
                case "side" -> {
                    if (!"left".equals(v) && !"right".equals(v)) throw bad("side 는 left · right 입니다.");
                    out.put("side", v);
                }
                case "width" -> {
                    if (!(v instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue()) || n.intValue() < 160 || n.intValue() > 360)
                        throw bad("width 는 160~360 입니다.");
                    out.put("width", n.intValue());
                }
                case "tabOrder" -> {
                    if (!(v instanceof Map<?, ?> m) || m.size() > 20) throw bad("tabOrder 는 묶음별 목록입니다.");
                    Map<String, Object> order = new LinkedHashMap<>();
                    for (Map.Entry<?, ?> g : m.entrySet()) {
                        String group = String.valueOf(g.getKey());
                        if (!ID.matcher(group).matches()) throw bad("묶음 id 형식이 아닙니다.");
                        order.put(group, ids(g.getValue(), "tabOrder"));
                    }
                    out.put("tabOrder", order);
                }
                default -> out.put(e.getKey(), ids(v, e.getKey())); // groupOrder · pinned
            }
        }
        return out;
    }

    private static List<String> ids(Object v, String field) {
        if (!(v instanceof List<?> list) || list.size() > MAX_IDS) throw bad(field + " 는 id 목록입니다.");
        List<String> out = new ArrayList<>();
        for (Object x : list) {
            if (!(x instanceof String s) || !ID.matcher(s).matches()) throw bad(field + " 의 id 형식이 아닙니다.");
            if (!out.contains(s)) out.add(s);
        }
        return out;
    }
}
