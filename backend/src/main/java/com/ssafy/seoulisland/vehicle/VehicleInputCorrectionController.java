package com.ssafy.seoulisland.vehicle;

import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import tools.jackson.databind.DeserializationFeature;

@RestController
class VehicleInputCorrectionController {
    private final VehicleInputCorrection service;
    private final tools.jackson.databind.json.JsonMapper json;
    VehicleInputCorrectionController(VehicleInputCorrection service, tools.jackson.databind.json.JsonMapper json) { this.service = service; this.json = json; }
    record Create(UUID fileId, UUID requestKey) {}
    record Claim(String version) {}
    record Complete(UUID leaseToken, String png, boolean failed) {}

    @GetMapping("/api/v1/vehicle-input/correction/options")
    Map<String,Object> options(@CurrentPlayer PlayerPrincipal me) { return service.options(me.playerId()); }
    @PostMapping("/api/v1/vehicle-input/corrections")
    Map<String,Object> create(@CurrentPlayer PlayerPrincipal me, HttpServletRequest input) throws java.io.IOException {
        var request = body(input, 1024, Create.class);
        return service.create(me.playerId(), request.fileId(), request.requestKey());
    }
    @GetMapping("/api/v1/vehicle-input/corrections/{id}")
    Map<String,Object> get(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) { return service.get(me.playerId(), id); }
    @DeleteMapping("/api/v1/vehicle-input/corrections/{id}")
    void cancel(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) { service.cancel(me.playerId(), id); }
    @PostMapping({"/internal/v1/vehicle-input/claim", "/api/internal/v1/vehicle-input/claim"})
    Map<String,Object> claim(@RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String worker, HttpServletRequest input) throws java.io.IOException {
        var request = body(input, 1024, Claim.class);
        return service.claim(worker, request.version());
    }
    @PostMapping({"/internal/v1/vehicle-input/{id}/complete", "/api/internal/v1/vehicle-input/{id}/complete"})
    void complete(@RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String worker, @PathVariable UUID id,
            jakarta.servlet.http.HttpServletRequest input) throws java.io.IOException {
        var request = body(input, 4_010_000, Complete.class);
        if (request.leaseToken() == null) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        service.complete(worker, id, request.leaseToken(), request.png(), request.failed());
    }

    private <T> T body(HttpServletRequest input, int maxBytes, Class<T> type) throws java.io.IOException {
        byte[] bytes = input.getInputStream().readNBytes(maxBytes + 1);
        if (bytes.length > maxBytes) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        try {
            T value = json.readerFor(type).with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .with(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).readValue(bytes);
            if (value == null) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
            return value;
        } catch (RuntimeException error) { throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST); }
    }
}
