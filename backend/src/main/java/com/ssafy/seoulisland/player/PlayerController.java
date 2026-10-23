package com.ssafy.seoulisland.player;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.player.PlayerDtos.LoginRequest;
import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;
import com.ssafy.seoulisland.player.PlayerDtos.SpendRequest;
import com.ssafy.seoulisland.player.PlayerDtos.StampResponse;
import com.ssafy.seoulisland.player.PlayerDtos.UpdateRequest;

import jakarta.validation.Valid;

// 로그인 없이 id 만으로 벨·기록·소지품을 바꾸는 예전 데모 API. 지금 프론트는 /api/v1 만 쓴다.
// local · test 프로필에만 있다. prod 에는 이 경로가 없다 (SecurityConfig 도 막는다).
@Profile({"local", "test"})
@RestController
@RequestMapping("/api/players")
public class PlayerController {

    private final PlayerService service;

    public PlayerController(PlayerService service) {
        this.service = service;
    }

    /** 주민 등록 (같은 이름이면 이어서 하기) */
    @PostMapping
    public PlayerResponse login(@Valid @RequestBody LoginRequest req) {
        return service.login(req.nickname(), req.look());
    }

    @GetMapping("/{id}")
    public PlayerResponse get(@PathVariable Long id) {
        return service.get(id);
    }

    /** 생김새·낚시 도감 저장 */
    @PatchMapping("/{id}")
    public PlayerResponse update(@PathVariable Long id, @RequestBody UpdateRequest req) {
        return service.update(id, req.look(), req.dex());
    }

    /** 택시 요금 등 벨 쓰기 */
    @PostMapping("/{id}/spend")
    public PlayerResponse spend(@PathVariable Long id, @Valid @RequestBody SpendRequest req) {
        return service.spend(id, req.amount());
    }

    @PostMapping("/{id}/stamps/{stampId}")
    public StampResponse stamp(@PathVariable Long id, @PathVariable String stampId) {
        return service.stamp(id, stampId);
    }
}
