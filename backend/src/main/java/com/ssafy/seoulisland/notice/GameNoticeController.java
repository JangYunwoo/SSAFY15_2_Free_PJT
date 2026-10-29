package com.ssafy.seoulisland.notice;

import java.util.Map;
import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 📢 게임 공지.
 *
 * <pre>
 * GET  /api/v1/notices?before=id         (로그인 불필요) 공지 기록 최근 30개 → { items: [{ id, kind, title, body, data, at, read? }], more, unread? }
 *                                        (read · unread 는 로그인한 회원만)
 * GET  /api/v1/me/notices/pending        아직 [확인] 안 한 공지 (오래된 것부터, 최대 20) → { items }
 * POST /api/v1/me/notices/seen {upTo}    upTo 까지 [확인] 함 → { seenId }
 * GET  /api/v1/me/notices/unread         폰 공지 앱에서 안 읽은 수 → { unread }
 * POST /api/v1/me/notices/{id}/read      하나 읽음 → { unread }
 * POST /api/v1/me/notices/read-all       모두 읽음 → { unread: 0 }
 * </pre>
 */
@RestController
public class GameNoticeController {
    private final GameNoticeService notices;
    public GameNoticeController(GameNoticeService notices) { this.notices = notices; }
    private UUID me(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).playerId(); }

    public record Seen(Long upTo) {}

    @GetMapping("/api/v1/notices") Object list(@RequestParam(required = false) Long before, Authentication auth) {
        return notices.list(before, auth != null && auth.getPrincipal() instanceof PlayerPrincipal p ? p.playerId() : null);
    }
    @GetMapping("/api/v1/me/notices/pending") Object pending(Authentication auth) { return notices.pending(me(auth)); }
    @GetMapping("/api/v1/me/notices/unread") Object unread(Authentication auth) { return Map.of("unread", notices.unread(me(auth))); }
    @PostMapping("/api/v1/me/notices/{id}/read") Object read(Authentication auth, @PathVariable long id) { return notices.read(me(auth), id); }
    @PostMapping("/api/v1/me/notices/read-all") Object readAll(Authentication auth) { return notices.readAll(me(auth)); }

    @PostMapping("/api/v1/me/notices/seen")
    Map<String, Object> seen(Authentication auth, @RequestBody Seen body) {
        if (body == null || body.upTo() == null) throw new ApiProblem(400, "INVALID_REQUEST", "upTo 를 넣어 주세요.");
        return notices.seen(me(auth), body.upTo());
    }
}
