package com.ssafy.seoulisland.survival;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/survival")
public class SurvivalController {
    private final SurvivalService service;
    public SurvivalController(SurvivalService service){this.service=service;}
    public record Create(String name,Integer capacity,JsonNode art,JsonNode look){}
    public record Join(JsonNode art,JsonNode look){}
    @GetMapping("/rooms") public Object rooms(){return Map.of("items",service.list());}
    @GetMapping("/me") public ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal me){Object r=service.me(me.playerId());return r==null?ResponseEntity.noContent().build():ResponseEntity.ok(r);}
    @PostMapping("/rooms") public Object create(@CurrentPlayer PlayerPrincipal me,@RequestBody Create body){return service.create(me,body.name(),body.capacity(),body.art(),body.look());}
    @PostMapping("/rooms/{id}/join") public Object join(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody Join body){return service.join(me,id,body.art(),body.look());}
    @PostMapping("/leave") public Object leave(@CurrentPlayer PlayerPrincipal me){service.leave(me.playerId());return Map.of("ok",true);}
    @PostMapping("/rooms/{id}/leave") public Object leaveRoom(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){service.leave(me.playerId(),id);return Map.of("ok",true);}
    @ExceptionHandler(IllegalArgumentException.class) ResponseEntity<?> invalid(IllegalArgumentException ex){return ResponseEntity.badRequest().body(Map.of("code","SURVIVAL_INVALID_REQUEST","message",ex.getMessage()));}
}
