package com.ssafy.seoulisland.voice;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.voice.VoiceTokenService.VoiceToken;

/**
 * 근접 보이스 참가 토큰. {@code POST /api/v1/me/voice/token} → {@code 201 { serverUrl, participantToken, expiresAt }}
 *
 * <p>로그인 필요 ({@code /api/v1/**}). 손님은 401 {@code AUTH_REQUIRED}.
 * 본문은 받지 않는다 — identity · 방 · 권한을 보내도 무시하고 서버 값만 쓴다.
 */
@RestController
@RequestMapping("/api/v1/me/voice")
public class VoiceController {

    private final VoiceTokenService tokens;

    public VoiceController(VoiceTokenService tokens) {
        this.tokens = tokens;
    }

    @PostMapping("/token")
    public ResponseEntity<VoiceToken> token(@CurrentPlayer PlayerPrincipal me) {
        return ResponseEntity.status(201).cacheControl(CacheControl.noStore()).body(tokens.issue(me));
    }
}
