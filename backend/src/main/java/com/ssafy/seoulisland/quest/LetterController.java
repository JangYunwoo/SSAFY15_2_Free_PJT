package com.ssafy.seoulisland.quest;

import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 💌 주민 편지 퀘스트 (회원만 · 새 퀘스트 1차).
 *
 * <pre>
 * GET  /api/v1/me/letters        → { letters: [{ code, sender, face, category, task, title, body, action, sentAt, done }], open, max, remaining }
 *                                   + reward(끝난 편지는 받은 냥 · 열린 편지는 끝내면 받을 고정 냥) · nextInSeconds(다음 편지까지 남은 초 · 0 = 보내도 됨 · null = 더 못 보냄)
 *                                   (열린 편지는 보낸 뒤의 증거를 보고 끝났으면 done=true 로 바꿈)
 * POST /api/v1/me/letters/next   → 위와 같고 + sent (이번에 보낸 편지 code 목록 · 처음이면 첫 편지들을 한꺼번에)
 * POST /api/v1/me/letters/night-view → 남산타워 전망대에서 내려옴: 위와 같고 + seen (+ reason: NOT_OPEN · NOT_EVENING · NOT_AT_NAMSAN)
 * POST /api/v1/me/letters/subway-ride  { from, to } → 순환열차를 타고 내림: 위와 같고 + ridden
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/me/letters")
public class LetterController {
    private final LetterService letters;
    public LetterController(LetterService letters) { this.letters = letters; }
    private UUID me(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).playerId(); }

    @GetMapping Object list(Authentication auth) { return letters.list(me(auth)); }
    @PostMapping("/next") Object next(Authentication auth) { return letters.next(me(auth)); }
    @PostMapping("/night-view") Object nightView(Authentication auth) { return letters.nightViewSeen(me(auth)); }
    @PostMapping("/subway-ride") Object subwayRide(Authentication auth, @RequestBody(required = false) SubwayRide body) {
        return letters.subwayRidden(me(auth), body == null ? null : body.from(), body == null ? null : body.to());
    }

    record SubwayRide(String from, String to) {}
}
