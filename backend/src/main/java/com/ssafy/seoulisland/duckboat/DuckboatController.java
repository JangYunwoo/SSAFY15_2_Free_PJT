package com.ssafy.seoulisland.duckboat;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@RestController
@RequestMapping("/api/v1/duckboat")
public class DuckboatController {
    private final DuckboatService service;
    public DuckboatController(DuckboatService service){this.service=service;}
    public record Create(String name,tools.jackson.databind.JsonNode look){}
    public record Join(tools.jackson.databind.JsonNode look){}
    @GetMapping("/rooms") public Object rooms(){return Map.of("items",service.list());}
    @GetMapping("/me") public ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal p){var r=service.me(p.playerId());return r==null?ResponseEntity.noContent().build():ResponseEntity.ok(r);}
    @PostMapping("/rooms") public Object create(@CurrentPlayer PlayerPrincipal p,@RequestBody Create b){return service.create(p,b.name(),b.look());}
    @PostMapping("/quick") public Object quick(@CurrentPlayer PlayerPrincipal p,@RequestBody Join b){return service.quick(p,b.look());}
    @PostMapping("/rooms/{id}/join") public Object join(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID id,@RequestBody Join b){return service.join(p,id,b.look());}
    @PostMapping("/rooms/{id}/leave") public Object leave(@CurrentPlayer PlayerPrincipal p,@PathVariable UUID id){service.leave(p.playerId(),id);return Map.of("ok",true);}
    @ExceptionHandler(IllegalArgumentException.class) public ResponseEntity<?> invalid(IllegalArgumentException e){return ResponseEntity.badRequest().body(Map.of("code","DUCKBOAT_INVALID_REQUEST","message",e.getMessage()));}
    @ExceptionHandler(com.ssafy.seoulisland.mvp.ApiProblem.class) public ResponseEntity<?> problem(com.ssafy.seoulisland.mvp.ApiProblem e){return ResponseEntity.status(e.status()).body(Map.of("code",e.code(),"message",e.getMessage()));}
}
