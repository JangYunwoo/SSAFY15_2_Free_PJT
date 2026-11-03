package com.ssafy.seoulisland.fishing;

import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** 배낚시: 배 목록 · 예전 출항 끝내기. 출항권 사기는 없앴다 (POST /trips → 410) */
@RestController
@RequestMapping("/api/v1/fishing/boat")
public class FishingBoatController {
    private final FishingBoatService boats;

    public FishingBoatController(FishingBoatService boats) {
        this.boats = boats;
    }

    @GetMapping
    public Map<String, Object> current(@CurrentPlayer PlayerPrincipal me) {
        return boats.current(me);
    }

    @PostMapping("/trips")
    public ResponseEntity<?> start(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key,
            @RequestBody FishingBoatService.StartRequest body) {
        var result = boats.start(me, key, body);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/trips/current/end")
    public Map<String, Object> end(@CurrentPlayer PlayerPrincipal me) {
        return boats.end(me);
    }
}
