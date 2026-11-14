package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * NPC 릴레이 전용 내부 API. 인증은 3D worker 와 같은 {@code WorkerAuthFilter}(X-Worker-Id · X-Worker-Secret)가 맡는다.
 *
 * <pre>
 * POST /internal/v1/npc-llm/claim           { kinds?: [chat, stt, tts, tts-omnivoice], minAgeMs?: 보조 PC 는 이만큼 기다린 작업만 }
 *                                            -> 200 { jobId, kind, ... } | 204 (20초 동안 없음)
 *        kind=chat { model, keepAlive, format, options, messages } · stt { audio(base64), contentType } · tts { text, speed, pitch }
 * POST /internal/v1/npc-llm/{jobId}/complete chat { content } · stt { text } · tts { audio(base64) } | { unavailable: true }
 *                                            -> 200 | 404 (이미 끝났거나 시간 초과)
 * POST /internal/v1/npc-llm/{jobId}/fail     { error }   -> 200 (다른 PC 에 다시 맡겼거나 실패 처리) | 404
 * 헤더 X-Relay-Id: PC 마다 다른 이름 (실패한 작업을 그 PC 에 다시 안 주고, 로그에 어느 PC 인지 남김). 없으면 예전 릴레이로 본다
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

    record Claim(List<String> kinds, Long minAgeMs, NpcRelay.Health status) {
    }

    @PostMapping("/seat-readiness")
    public ResponseEntity<Void> seatReadiness(@RequestHeader("X-Relay-Id") String relayId,
            jakarta.servlet.http.HttpServletRequest request) {
        NpcRelay r = relay.getIfAvailable();
        if (r == null) return ResponseEntity.notFound().build();
        try {
            byte[] raw = request.getInputStream().readNBytes(1025);
            if (raw.length > 1024) return ResponseEntity.badRequest().build();
            var mapper = tools.jackson.databind.json.JsonMapper.builder()
                    .enable(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
            var body = mapper.readTree(raw);
            if (!body.isObject() || body.size() != 3 || !body.path("protocolVersion").isInt()
                    || body.path("protocolVersion").asInt() != 1 || !body.path("ready").isBoolean()
                    || !body.path("model").isString()) return ResponseEntity.badRequest().build();
            r.seatReadiness(relayId, body.path("model").asText(), body.path("ready").asBoolean());
            return ResponseEntity.noContent().build();
        } catch (RuntimeException | java.io.IOException e) { return ResponseEntity.badRequest().build(); }
    }

    @PostMapping("/claim")
    public ResponseEntity<Map<String, Object>> claim(@RequestHeader(value = "X-Relay-Id", required = false) String relayId,
            @RequestBody(required = false) Claim body) throws InterruptedException {
        NpcRelay r = relay.getIfAvailable();
        if (r == null) {
            return ResponseEntity.notFound().build();
        }
        List<String> kinds = body == null ? null : body.kinds();
        Duration minAge = Duration.ofMillis(body == null || body.minAgeMs() == null ? 0 : Math.clamp(body.minAgeMs(), 0, 10_000));
        return r.claim(relayId, kinds, minAge, CLAIM_WAIT, body == null ? null : body.status()).map(job -> ResponseEntity.ok(r.payload(job)))
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/{jobId}/complete")
    public ResponseEntity<Void> complete(@PathVariable String jobId, @RequestBody Map<String, Object> body) {
        NpcRelay r = relay.getIfAvailable();
        return r != null && r.finish(jobId, body) ? ResponseEntity.ok().build() : ResponseEntity.notFound().build();
    }

    @PostMapping("/{jobId}/fail")
    public ResponseEntity<Void> fail(@PathVariable String jobId, @RequestBody Failed body,
            @RequestHeader(value = "X-Relay-Id", required = false) String relayId) {
        NpcRelay r = relay.getIfAvailable();
        return r != null && r.fail(jobId, body.error(), relayId) ? ResponseEntity.ok().build() : ResponseEntity.notFound().build();
    }
}
