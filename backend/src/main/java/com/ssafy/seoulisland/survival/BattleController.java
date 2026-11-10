package com.ssafy.seoulisland.survival;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@RestController
@RequestMapping("/api/v1/survival/battle")
public class BattleController {
    private final BattleService service;private final BattleStore store;
    public BattleController(BattleService service,BattleStore store){this.service=service;this.store=store;}
    @GetMapping("/rules") public Object rules(){return BattleRules.DATA;}
    @GetMapping("/rooms") public Object rooms(){return Map.of("items",service.list());}
    @GetMapping("/me") public Object me(@CurrentPlayer PlayerPrincipal me){Object value=service.mine(me.playerId());return value==null?ResponseEntity.noContent().build():value;}
    @PostMapping("/rooms") public Object queue(@CurrentPlayer PlayerPrincipal me,@RequestBody JsonNode body){
        String fpsMap=BattleFpsBridge.mapChoice(body);
        return body.path("mode").asText().equals("create")?service.create(me,body.path("look"),body.path("name").asText("친구와 배틀로얄"),body.path("visibility").asText("public"),body.path("gameMode").asText("solo"),fpsMap):service.queue(me,body.path("look"),fpsMap);
    }
    @PostMapping("/rooms/{id}/join") public Object join(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody JsonNode body){return service.join(me,id,body.path("look"));}
    @PostMapping("/join") public Object joinCode(@CurrentPlayer PlayerPrincipal me,@RequestBody JsonNode body){return service.joinCode(me,body.path("code").asText(),body.path("look"));}
    @PostMapping("/practice") public Object practice(@CurrentPlayer PlayerPrincipal me,@RequestBody JsonNode body){return service.practice(me,body.path("look"),body.path("difficulty").asText("normal"),body.path("companion").asText(null),BattleFpsBridge.mapChoice(body));}
    @PostMapping("/rooms/{id}/fps-session") public Object fpsSession(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody JsonNode body){return service.fpsSession(id,me.playerId(),body.path("loadingId").asText());}
    @PostMapping("/rooms/{id}/rematch") public Object rematch(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){return service.rematch(me,id);}
    @PostMapping("/rooms/{id}/leave") public Object leave(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){service.leave(me.playerId(),id);return Map.of("ok",true);}
    @GetMapping("/artworks") public Object artworks(@CurrentPlayer PlayerPrincipal me){return Map.of("items",store.artworks(me.playerId()));}
    @PutMapping("/artworks/{category}") public ResponseEntity<Void> artworkEditingRemoved(){return ResponseEntity.status(410).build();}
    @GetMapping("/history") public Object history(@CurrentPlayer PlayerPrincipal me){return Map.of("items",store.history(me.playerId()));}
    @ExceptionHandler(ApiProblem.class) ResponseEntity<?> business(ApiProblem ex){return ResponseEntity.status(ex.status()).body(Map.of("code",ex.code(),"message",ex.getMessage()));}
    @ExceptionHandler(IllegalArgumentException.class) ResponseEntity<?> invalid(IllegalArgumentException ex){return ResponseEntity.badRequest().body(Map.of("code","BATTLE_INVALID_REQUEST","message",ex.getMessage()));}
}
