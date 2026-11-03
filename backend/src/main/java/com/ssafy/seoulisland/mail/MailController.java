package com.ssafy.seoulisland.mail;

import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 📱 폰 메일함 (회원만).
 *
 * <pre>
 * GET  /api/v1/me/mail?before=id     최근 30통 → { items: [{ id, kind, title, body, data, at, read, attachment? }], more, unread }
 *                                    attachment = { coins, claimed, claimAt? } (냥이 첨부된 메일만 · claimAt=cityhall 이면 시청에서 받음)
 * GET  /api/v1/me/mail/unread        → { unread }
 * POST /api/v1/me/mail/{id}/read     → { unread }
 * POST /api/v1/me/mail/read-all      → { unread: 0 }
 * POST /api/v1/me/mail/{id}/claim    첨부 냥 받기 → { id, coins, coinBalance, unread } (첨부 없음 · 이미 받음 · 시청에서 받는 메일 409)
 * GET  /api/v1/me/mail/city-hall     🏛️ 서울시청 민원실에서 받을 지원금 → { items: [{ id, code, title, coins, at }] } (안 받은 것만)
 * POST /api/v1/me/mail/city-hall/claim?mailId=  🏛️ 민원실에서 지원금 받기 → { id, coins, coinBalance, unread }
 *                                    (mailId 없으면 가장 먼저 온 것 · 받을 것 없음 404 CITY_HALL_NOTHING)
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/mail")
public class MailController {
    private final MailService mail;
    public MailController(MailService mail) { this.mail = mail; }
    private UUID me(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).playerId(); }

    @GetMapping Object list(Authentication auth, @RequestParam(required = false) Long before) { return mail.list(me(auth), before); }
    @GetMapping("/unread") Object unread(Authentication auth) { return java.util.Map.of("unread", mail.unread(me(auth))); }
    @PostMapping("/{id}/read") Object read(Authentication auth, @PathVariable long id) { return mail.read(me(auth), id); }
    @PostMapping("/{id}/claim") Object claim(Authentication auth, @PathVariable long id) { return mail.claim(me(auth), id); }
    @GetMapping("/city-hall") Object cityHall(Authentication auth) { return mail.cityHallPending(me(auth)); }
    @PostMapping("/city-hall/claim") Object claimAtCityHall(Authentication auth, @RequestParam(required = false) Long mailId) {
        return mail.claimAtCityHall(me(auth), mailId);
    }
    @PostMapping("/read-all") Object readAll(Authentication auth) { return mail.readAll(me(auth)); }
}
