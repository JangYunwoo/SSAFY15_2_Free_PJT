package com.ssafy.seoulisland.island;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 지금 섬에 몇 명 있는지 (주민 등록 화면에 보여 줌) */
@RestController
@RequestMapping("/api/island")
public class IslandController {

    private final Island island;

    public IslandController(Island island) {
        this.island = island;
    }

    public record IslandStatus(int online, int max) {
    }

    @GetMapping
    public IslandStatus status() {
        return new IslandStatus(island.joinedCount(), island.maxPlayers());
    }
}
