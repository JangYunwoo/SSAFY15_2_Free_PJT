package com.ssafy.seoulisland.property;

import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 📮 단독주택 방명록 (집 앞 우체통 · 회원만, {@link HomeGuestbookService}).
 *
 * <pre>
 * GET  /api/v1/home-sites/{propertyId}/guestbook?before=id
 *        집주인 → { propertyId, ownerName, mine: true, items: [{ id, authorName, body, at }], more, maxLength }   받은 방명록 30통씩
 *        손님   → { propertyId, ownerName, mine: false, items: 이 집이 받은 방명록 30통씩 (다른 사람 것도), more, remaining, maxLength }
 *        404 HOME_NOT_FOUND
 * POST /api/v1/home-sites/{propertyId}/guestbook   { text } → 201 { item, remaining }
 *        400 GUESTBOOK_EMPTY | GUESTBOOK_TOO_LONG{maxLength} · 404 HOME_NOT_FOUND · 409 GUESTBOOK_OWN_HOME | NOT_ON_ISLAND | GUESTBOOK_TOO_FAR
 *        429 GUESTBOOK_LIMIT{perDay} (한 집에 24시간 3통)
 *        받은 사람이 섬에 있으면 바로, 없으면 다음 접속 때 메일 GUESTBOOK 이 간다
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/home-sites/{propertyId}/guestbook")
public class HomeGuestbookController {
    private final HomeGuestbookService guestbook;

    public HomeGuestbookController(HomeGuestbookService guestbook) { this.guestbook = guestbook; }

    record Write(@NotNull String text) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    private UUID me(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).playerId(); }

    @GetMapping
    Map<String, Object> view(Authentication auth, @PathVariable UUID propertyId, @RequestParam(required = false) Long before) {
        return guestbook.view(me(auth), propertyId, before);
    }

    @PostMapping
    ResponseEntity<?> write(Authentication auth, @PathVariable UUID propertyId, @Valid @RequestBody Write body) {
        return ResponseEntity.status(201).body(guestbook.post(me(auth), propertyId, body.text()));
    }
}
