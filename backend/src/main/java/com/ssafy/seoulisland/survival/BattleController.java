package com.ssafy.seoulisland.survival;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/survival/battle")
public class BattleController {
    private final BattleService service;private final BattleStore store;
    public BattleController(BattleService service,BattleStore store){this.service=service;this.store=store;}
    @GetMapping("/rules") public Object rules(){return BattleRules.DATA;}
    @GetMapping("/rooms") public Object rooms(){return Map.of("items",service.list());}
    @GetMapping("/me") public Object me(@CurrentPlayer PlayerPrincipal me){Object value=service.mine(me.playerId());return value==null?ResponseEntity.noContent().build():value;}
    @PostMapping("/rooms") public Object queue(@CurrentPlayer PlayerPrincipal me,@RequestBody JsonNode body){return service.queue(me,body.path("look"));}
    @PostMapping("/practice") public Object practice(@CurrentPlayer PlayerPrincipal me,@RequestBody JsonNode body){return service.practice(me,body.path("look"));}
    @PostMapping("/rooms/{id}/leave") public Object leave(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){service.leave(me.playerId(),id);return Map.of("ok",true);}
    @GetMapping("/artworks") public Object artworks(@CurrentPlayer PlayerPrincipal me){return Map.of("items",store.artworks(me.playerId()));}
    @PutMapping("/artworks/{category}") public Object save(@CurrentPlayer PlayerPrincipal me,@PathVariable String category,@RequestBody JsonNode body){return Map.of("items",store.saveArt(me.playerId(),category,body.path("art"),body.path("revision").asInt(0)));}
    @GetMapping("/history") public Object history(@CurrentPlayer PlayerPrincipal me){return Map.of("items",store.history(me.playerId()));}
    @ExceptionHandler(IllegalArgumentException.class) ResponseEntity<?> invalid(IllegalArgumentException ex){return ResponseEntity.badRequest().body(Map.of("code","BATTLE_INVALID_REQUEST","message",ex.getMessage()));}
}
