package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * NPC 릴레이 전용 내부 API. 인증은 3D worker 와 같은 {@code WorkerAuthFilter}(X-Worker-Id · X-Worker-Secret)가 맡는다.
 *
 * <pre>
 * POST /internal/v1/npc-llm/claim           -> 200 { jobId, kind, ... } | 204 (20초 동안 없음)
 *        kind=chat { model, keepAlive, format, options, messages } · stt { audio(base64), contentType } · tts { text, speed, pitch }
 * POST /internal/v1/npc-llm/{jobId}/complete chat { content } · stt { text } · tts { audio(base64) } | { unavailable: true }
 *                                            -> 200 | 404 (이미 끝났거나 시간 초과)
 * POST /internal/v1/npc-llm/{jobId}/fail     { error }   -> 200 | 404
 * </pre>
 *
 * <p>같은 API 가 {@code /api/internal/v1/npc-llm/**} 에도 있다. 운영 nginx 는 {@code /api/} 만 백엔드로 넘기므로
 * 릴레이는 이쪽으로 붙는다 (nginx 설정을 따로 고치지 않아도 됨).
 *
 * <p>relay 모드가 아니면 404. 플레이어 말 · 대답은 로그에 남기지 않는다.
 */
@RestController
@RequestMapping({"/internal/v1/npc-llm", "/api/internal/v1/npc-llm"})
public class NpcRelayController {

    /** 릴레이 한 번의 긴 기다림 (그동안 질문이 오면 바로 돌려준다) */
    static final Duration CLAIM_WAIT = Duration.ofSeconds(20);

    private final ObjectProvider<NpcRelay> relay;

    public NpcRelayController(ObjectProvider<NpcRelay> relay) {
        this.relay = relay;
    }

    record Failed(String error) {
    }

    @PostMapping("/claim")
    public ResponseEntity<Map<String, Object>> claim() throws InterruptedException {
        NpcRelay r = relay.getIfAvailable();
        if (r == null) {
            return ResponseEntity.notFound().build();
        }
        return r.claim(CLAIM_WAIT).map(job -> ResponseEntity.ok(r.payload(job))).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/{jobId}/complete")
    public ResponseEntity<Void> complete(@PathVariable String jobId, @RequestBody Map<String, Object> body) {
        NpcRelay r = relay.getIfAvailable();
        return r != null && r.finish(jobId, body) ? ResponseEntity.ok().build() : ResponseEntity.notFound().build();
    }

    @PostMapping("/{jobId}/fail")
    public ResponseEntity<Void> fail(@PathVariable String jobId, @RequestBody Failed body) {
        NpcRelay r = relay.getIfAvailable();
        return r != null && r.fail(jobId, body.error()) ? ResponseEntity.ok().build() : ResponseEntity.notFound().build();
    }
}
