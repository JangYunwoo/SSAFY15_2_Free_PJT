package com.ssafy.seoulisland.admin.query;

import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * DB 빠른 조회 (F-4) — 읽기만.
 *
 * <pre>
 * GET  /api/v1/admin/queries              프리셋 목록 + SQL 창 상태 {enabled, configured, allowed}
 * GET  /api/v1/admin/queries/{id}?days&…  프리셋 실행 → {columns, rows, truncated} (화면이 표 · CSV)
 * POST /api/v1/admin/sql-console          {sql} 읽기 전용 SQL 창 (정해진 GitLab 관리자만, 원문 감사)
 * </pre>
 */
@RestController
public class AdminQueryController {

    private final AdminGuard admins;
    private final AdminQueryService queries;
    private final SqlConsoleService console;

    public AdminQueryController(AdminGuard admins, AdminQueryService queries, SqlConsoleService console) {
        this.admins = admins;
        this.queries = queries;
        this.console = console;
    }

    @GetMapping("/api/v1/admin/queries")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("presets", queries.presets(), "console", console.status(me.accountId()));
    }

    @GetMapping("/api/v1/admin/queries/{id}")
    public Map<String, Object> run(@CurrentPlayer PlayerPrincipal me, @PathVariable String id,
                                   @RequestParam Map<String, String> params) {
        admins.require(me.accountId());
        return queries.run(id, params);
    }

    public record Sql(String sql) {}

    @AdminWrite(value = "SQL_CONSOLE", read = true)
    @PostMapping("/api/v1/admin/sql-console")
    public Map<String, Object> sql(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Sql body,
                                   HttpServletRequest request) {
        admins.require(me.accountId());
        return console.run(me.accountId(), me.playerId(), body == null ? null : body.sql(), request.getRemoteAddr());
    }
}
