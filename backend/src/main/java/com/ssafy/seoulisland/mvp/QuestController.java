package com.ssafy.seoulisland.mvp;

import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1")
public class QuestController {
    private final QuestService quests;
    public QuestController(QuestService quests) { this.quests=quests; }
    private UUID account(Authentication auth) { return ((PlayerPrincipal)auth.getPrincipal()).accountId(); }
    private ResponseEntity<?> result(QuestService.Result r) { return ResponseEntity.status(r.status()).body(r.body()); }
    record Collect(@NotNull UUID questRunId) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }

    @GetMapping("/quests") Object quests() { return quests.quests(); }
    @GetMapping("/me/daily-quest-bonus") Object dailyBonus(Authentication auth) { return quests.dailyBonus(account(auth)); }
    @PostMapping("/me/daily-quest-bonus/claim")
    ResponseEntity<?> claimDailyBonus(Authentication auth,@RequestHeader("Idempotency-Key") String key,@RequestBody(required=false) String body) {
        noBody(body);
        return result(quests.claimDailyBonus(account(auth),key));
    }
    @GetMapping("/collectibles") Object collectibles(Authentication auth) { return quests.collectibles(account(auth)); }
    @PostMapping("/quests/{code}/accept")
    ResponseEntity<?> accept(Authentication auth,@PathVariable String code,@RequestHeader("Idempotency-Key") String key,
            @RequestBody(required=false) String body) {
        noBody(body);
        return result(quests.accept(account(auth),code,key));
    }
    @GetMapping("/me/quest-runs") Object runs(Authentication auth,@RequestParam(required=false) String status) { return quests.runs(account(auth),status); }
    @GetMapping("/me/quest-runs/{id}") Object detail(Authentication auth,@PathVariable UUID id) { return quests.detail(account(auth),id); }
    @PostMapping("/collectibles/{id}/collect")
    ResponseEntity<?> collect(Authentication auth,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Collect body) {
        return result(quests.collect(account(auth),id,body.questRunId(),key));
    }
    record Arrive(@NotNull Double x,@NotNull Double z) {
        Arrive {
            for (Double v : new Double[]{x,z})
                if (v!=null && (!Double.isFinite(v) || Math.abs(v)>1000)) throw new ApiProblem(400,"INVALID_REQUEST","올바른 위치가 아닙니다.");
        }
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); }
    }
    @PostMapping("/quest-runs/{id}/checkpoints/{code}")
    ResponseEntity<?> checkpoint(Authentication auth,@PathVariable UUID id,@PathVariable String code,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Arrive body) {
        return result(quests.checkpoint(account(auth),id,code,body.x(),body.z(),key));
    }
    @PostMapping("/quest-runs/{id}/claim")
    ResponseEntity<?> claim(Authentication auth,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestBody(required=false) String body) {
        noBody(body);
        return result(quests.claim(account(auth),id,key));
    }
    @PostMapping("/quest-runs/{id}/abandon")
    ResponseEntity<?> abandon(Authentication auth,@PathVariable UUID id,@RequestHeader("Idempotency-Key") String key,
            @RequestBody(required=false) String body) {
        noBody(body);
        return result(quests.abandon(account(auth),id,key));
    }
    private void noBody(String body) {
        if (body!=null && !body.isBlank()) throw new ApiProblem(400,"INVALID_REQUEST","요청 본문이 없는 API입니다.");
    }
    @GetMapping("/me/inventory") Object inventory(Authentication auth) { return quests.inventory(account(auth)); }
    @GetMapping("/me/wallet") Object wallet(Authentication auth) { return quests.wallet(account(auth)); }
    @GetMapping("/me/coin-transactions") Object history(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return quests.history(account(auth),cursor,size);
    }
}
