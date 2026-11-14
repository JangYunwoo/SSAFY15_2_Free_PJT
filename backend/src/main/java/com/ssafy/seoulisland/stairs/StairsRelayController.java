package com.ssafy.seoulisland.stairs;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** /api/v1/stairs — 무한의 계단 이어달리기 방 (목록 · 내 방 · 빠른 참가 · 만들기(2:2 · 3:3) · 팀 골라 참가 · 나가기) */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.MAIN)
@RestController
@RequestMapping("/api/v1/stairs")
public class StairsRelayController {
    private final StairsRelayService service;
    public StairsRelayController(StairsRelayService service){this.service=service;}
    public record Create(String name,Integer size,tools.jackson.databind.JsonNode look){}
    public record Join(Integer team,tools.jackson.databind.JsonNode look){}
    @GetMapping("/rooms") public Object rooms(){return Map.of("items",service.list());}
    @GetMapping("/me") public ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal p){var r=service.me(p.playerId());return r==null?ResponseEntity.noContent().build():ResponseEntity.ok(r);}
    @PostMapping("/rooms") public Object create(@CurrentPlayer PlayerPrincipal p,@RequestBody Create b){return service.create(p,b.name(),b.size()==null?3:b.size(),b.look());}
    @PostMapping("/quick") public Object quick(@CurrentPlayer PlayerPrincipal p,@RequestBody Join b){return service.quick(p,b.look());}
    @PostMapping("/rooms/{id}/join") public Object join(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID id,@RequestBody Join b){return service.join(p,id,b.team()==null?-1:b.team(),b.look());}
    @PostMapping("/rooms/{id}/leave") public Object leave(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID id){service.userLeave(p.playerId(),id);return Map.of("ok",true);}
    @ExceptionHandler(IllegalArgumentException.class) public ResponseEntity<?> invalid(IllegalArgumentException e){return ResponseEntity.badRequest().body(Map.of("code","STAIRS_INVALID_REQUEST","message",e.getMessage()));}
    @ExceptionHandler(com.ssafy.seoulisland.mvp.ApiProblem.class) public ResponseEntity<?> problem(com.ssafy.seoulisland.mvp.ApiProblem e){return ResponseEntity.status(e.status()).body(Map.of("code",e.code(),"message",e.getMessage()));}
}
