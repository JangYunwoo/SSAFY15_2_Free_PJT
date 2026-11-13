package com.ssafy.seoulisland.casino.poker;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino/poker")
public class PokerController {
    private final PokerService service;
    public PokerController(PokerService service){this.service=service;}
    public record Create(String name,Boolean solo,Integer rounds,Integer buyIn,String currency){}
    public record Action(long revision,String kind,Integer amount){}
    public record Chat(String text){}
    public record Window(String windowId){}
    public record Settings(String name,Integer rounds,Integer buyIn,String currency){}
    @GetMapping("/rooms") public Object rooms(@CurrentPlayer PlayerPrincipal me){return service.list(me);}
    @GetMapping("/me") public ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal me,@RequestHeader(value="X-Casino-Window",required=false) String windowId){var r=service.me(me,windowId);return r==null?ResponseEntity.noContent().build():ResponseEntity.ok(r);}
    @PostMapping("/rooms") public Object create(@CurrentPlayer PlayerPrincipal me,@RequestBody Create body){return service.create(me,body.name(),Boolean.TRUE.equals(body.solo()),body.rounds()==null?3:body.rounds(),body.buyIn()==null?100:body.buyIn(),body.currency()==null?"COIN":body.currency());}
    @PostMapping("/rooms/{id}/join") public Object join(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){return service.join(me,id);}
    @PostMapping("/rooms/{id}/spectate") public Object spectate(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){return service.spectate(me,id);}
    @PostMapping("/rooms/{id}/settings") public Object settings(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody Settings body){return service.settings(me,id,body.name(),body.rounds(),body.buyIn(),body.currency());}
    @GetMapping("/rooms/{id}") public Object state(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestHeader(value="X-Casino-Window",required=false) String windowId){return service.state(me,id,windowId);}
    @PostMapping("/rooms/{id}/window/close") public Object closeWindow(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody Window body){service.closeWindow(me,id,body.windowId());return Map.of("ok",true);}
    @PostMapping("/rooms/{id}/actions") public Object action(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody Action body){return service.action(me,id,body.revision(),body.kind(),body.amount());}
    @PostMapping("/rooms/{id}/chat") public Object chat(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id,@RequestBody Chat body){return service.chat(me,id,body.text());}
    @PostMapping("/rooms/{id}/leave") public Object leave(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id){service.leave(me,id);return Map.of("ok",true);}
    @ExceptionHandler(IllegalArgumentException.class) public ResponseEntity<?> invalid(IllegalArgumentException e){return ResponseEntity.status(409).body(Map.of("code","POKER_INVALID_ACTION","message",e.getMessage()));}
}
