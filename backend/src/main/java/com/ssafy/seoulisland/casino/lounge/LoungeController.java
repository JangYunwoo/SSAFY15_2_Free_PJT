package com.ssafy.seoulisland.casino.lounge;

import java.util.Map;
import java.util.UUID;
import java.util.ArrayList;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.*;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/casino/lounge")
public class LoungeController {
    private final LoungeService service;
    public LoungeController(LoungeService service) { this.service=service; }
    private ResponseEntity<?> response(BusinessOperations.Result r) { return ResponseEntity.status(r.status()).body(r.body()); }
    static void requireSession(PlayerPrincipal player, String expectedPlayer) {
        if (expectedPlayer != null && !player.playerId().toString().equals(expectedPlayer))
            throw new ApiProblem(409,"SESSION_CHANGED","로그인 계정이 바뀌었어요. 로비를 다시 열어 주세요.");
    }
    static LoungeService.StartRequest startRequest(JsonNode body) {
        if(body==null || !body.path("game").isString() || !body.path("bets").isArray()
                || body.path("bets").size()>100) throw invalidInput();
        var bets=new ArrayList<LoungeRules.Bet>();
        for(JsonNode bet:body.path("bets")) {
            JsonNode amount=bet.path("amount");
            if(!bet.path("target").isString() || !amount.isIntegralNumber()
                    || amount.asDouble()<100 || amount.asDouble()>1000) throw invalidInput();
            bets.add(new LoungeRules.Bet(bet.path("target").asString(),amount.asLong()));
        }
        return new LoungeService.StartRequest(body.path("game").asString(),bets);
    }
    static LoungeService.ActionRequest actionRequest(JsonNode body) {
        if(body==null || !body.path("action").isString() || !body.path("expectedVersion").isIntegralNumber()
                || body.path("expectedVersion").asDouble()<1 || body.path("expectedVersion").asDouble()>Integer.MAX_VALUE)
            throw invalidInput();
        return new LoungeService.ActionRequest(body.path("action").asString(),body.path("expectedVersion").asInt());
    }
    private static ApiProblem invalidInput() {
        return new ApiProblem(422,"INVALID_LOUNGE_ACTION","정수 칩 수량과 올바른 경기 상태를 확인해 주세요.");
    }
    @PostMapping("/enter")
    public ResponseEntity<?> enter(@CurrentPlayer PlayerPrincipal p,
            @RequestHeader(value="Idempotency-Key",required=false) String key,
            @RequestHeader(value="X-Lounge-Player-ID",required=false) String expectedPlayer) {
        requireSession(p,expectedPlayer); return response(service.enter(p,key));
    }
    @GetMapping("/state")
    public Map<String,Object> state(@CurrentPlayer PlayerPrincipal p) { return service.state(p); }
    @PostMapping("/daily")
    public ResponseEntity<?> daily(@CurrentPlayer PlayerPrincipal p,
            @RequestHeader(value="Idempotency-Key",required=false) String key,
            @RequestHeader(value="X-Lounge-Player-ID",required=false) String expectedPlayer) {
        requireSession(p,expectedPlayer); return response(service.daily(p,key));
    }
    @PostMapping("/rounds")
    public ResponseEntity<?> start(@CurrentPlayer PlayerPrincipal p,
            @RequestHeader(value="Idempotency-Key",required=false) String key,
            @RequestHeader(value="X-Lounge-Player-ID",required=false) String expectedPlayer,
            @RequestBody JsonNode r) {
        requireSession(p,expectedPlayer); return response(service.start(p,startRequest(r),key));
    }
    @PostMapping("/rounds/{id}/actions")
    public ResponseEntity<?> action(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID id,
            @RequestHeader(value="Idempotency-Key",required=false) String key,
            @RequestHeader(value="X-Lounge-Player-ID",required=false) String expectedPlayer,
            @RequestBody JsonNode r) {
        requireSession(p,expectedPlayer); return response(service.action(p,id,actionRequest(r),key));
    }
    @PostMapping("/leave")
    public ResponseEntity<?> leave(@CurrentPlayer PlayerPrincipal p,
            @RequestHeader(value="Idempotency-Key",required=false) String key,
            @RequestHeader(value="X-Lounge-Player-ID",required=false) String expectedPlayer) {
        requireSession(p,expectedPlayer); return response(service.leave(p,key));
    }
}
