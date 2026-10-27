package com.ssafy.seoulisland.learning;

import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.learning.LearningDtos.StartRequest;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/me/learning")
@Validated
public class LearningController {
    private final LearningService learning;

    public LearningController(LearningService learning) { this.learning = learning; }

    @GetMapping
    Object state(@CurrentPlayer PlayerPrincipal me) { return learning.state(me.playerId()); }

    @PostMapping("/sessions")
    ResponseEntity<?> start(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody StartRequest request) {
        var result = learning.start(me.playerId(), request.durationMinutes(), key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/sessions/{sessionId}/claim")
    ResponseEntity<?> claim(@CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID sessionId,
            @RequestHeader("Idempotency-Key") String key) {
        var result = learning.claim(me.playerId(), sessionId, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
