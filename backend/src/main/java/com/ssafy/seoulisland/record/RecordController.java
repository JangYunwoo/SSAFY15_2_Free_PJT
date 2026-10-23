package com.ssafy.seoulisland.record;

import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.record.RecordDtos.RankingEntry;
import com.ssafy.seoulisland.record.RecordDtos.SubmitRequest;
import com.ssafy.seoulisland.record.RecordDtos.SubmitResponse;

import jakarta.validation.Valid;

// 로그인 없이 id 만으로 벨·기록·소지품을 바꾸는 예전 데모 API. 지금 프론트는 /api/v1 만 쓴다.
// local · test 프로필에만 있다. prod 에는 이 경로가 없다 (SecurityConfig 도 막는다).
@Profile({"local", "test"})
@RestController
public class RecordController {

    private final RecordService service;

    public RecordController(RecordService service) {
        this.service = service;
    }

    @PostMapping("/api/players/{id}/records")
    public SubmitResponse submit(@PathVariable Long id, @Valid @RequestBody SubmitRequest req) {
        return service.submit(id, req.gameId(), req.score(), req.coins());
    }

    @GetMapping("/api/rankings/{gameId}")
    public List<RankingEntry> ranking(@PathVariable String gameId, @RequestParam(defaultValue = "10") int size) {
        return service.ranking(gameId, size);
    }

    /** 미니게임 목록 (id → 이름) */
    @GetMapping("/api/games")
    public Map<String, GameCatalog.Game> games() {
        return GameCatalog.all();
    }
}
