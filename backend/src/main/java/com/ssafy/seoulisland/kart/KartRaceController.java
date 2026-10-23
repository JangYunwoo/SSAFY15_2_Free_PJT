package com.ssafy.seoulisland.kart;

import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceResponse;
import com.ssafy.seoulisland.kart.KartRaceDtos.StartRequest;
import com.ssafy.seoulisland.kart.KartRaceDtos.StartResponse;
import com.ssafy.seoulisland.kart.KartRaceDtos.TrackRecords;
import com.ssafy.seoulisland.racing.RaceBoardDtos.Ghost;
import com.ssafy.seoulisland.racing.RaceBoardDtos.GhostRequest;
import com.ssafy.seoulisland.racing.RaceBoardDtos.GhostSaved;

import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

/**
 * 카트 레이스 상세 기록 (회원만).
 *
 * <pre>
 * POST /api/v1/kart-races/start  { raceId, trackId, mode } → 200 { raceId, startedAt } (출발 티켓)
 * POST /api/v1/kart-races   Idempotency-Key 필수 → 200 (첫 저장 replay=false, 재전송 replay=true)
 *                           출발 티켓이 없거나 · 남의 것 · 이미 썼거나 · 완주 시간이 출발 뒤 지난 서버 시간보다 길면 409
 * </pre>
 *
 * 보상·생성 시각·최고 기록 여부는 서버가 정한다. 본문에 모르는 필드(createdAt, coins 등)가 오면 400 이다.
 * 본문은 문자열로 받아 직접 읽는다 — 타입 오류도 필드별 INVALID_RACE_RESULT 로 돌려주고,
 * 소수는 double 을 거치지 않고 BigDecimal 로 읽기 위해서다.
 */
@RestController
@RequestMapping("/api/v1")
public class KartRaceController {
    private final KartRaceService races;
    private final KartGhostService ghosts;
    private final ObjectReader reader;
    /** 레이싱 리그 7단계로 옛 카트 미니게임을 지웠다 — 새 판 기록(출발 · 결과 · 고스트 저장)은 기본으로 막고 조회만 남긴다. */
    private final boolean legacyWrites;

    public KartRaceController(KartRaceService races, KartGhostService ghosts, JsonMapper json,
            @Value("${app.kart.legacy-writes:false}") boolean legacyWrites) {
        this.races = races;
        this.ghosts = ghosts;
        this.legacyWrites = legacyWrites;
        this.reader = json.readerFor(JsonNode.class)
                .with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .with(StreamReadFeature.STRICT_DUPLICATE_DETECTION);
    }

    @PostMapping("/kart-races/start")
    StartResponse start(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) StartRequest body) {
        requireLegacyWrites();
        return races.start(me.playerId(), body);
    }

    @PostMapping("/kart-races")
    KartRaceResponse submit(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestBody(required = false) String body) {
        requireLegacyWrites();
        KartRaceService.requireKey(key);
        return races.submit(me.playerId(), key, KartRaceRules.parse(read(body)));
    }

    /** 내 트랙·모드별 최고 기록·최고 랩 (결과 화면 · 트랙 고르기 화면). */
    @GetMapping("/kart-races/records")
    TrackRecords records(@CurrentPlayer PlayerPrincipal me) {
        return races.records(me.playerId());
    }

    /** 17단계: 내 타임어택 완주 한 판의 입력 trace 를 고스트로 저장 (같은 판 같은 내용 재전송은 replay, 다르면 409). */
    @PutMapping("/kart-races/{raceId}/ghost")
    GhostSaved saveGhost(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID raceId, @RequestBody GhostRequest body) {
        requireLegacyWrites();
        return ghosts.save(me.playerId(), raceId, body);
    }

    /** from=me 내 최고 기록 고스트 · from=top 이 트랙 타임어택 1위 고스트. 없으면 404. */
    @GetMapping("/kart-ghosts")
    Ghost ghost(@CurrentPlayer PlayerPrincipal me, @RequestParam String track, @RequestParam(defaultValue = "me") String from) {
        return ghosts.find(me.playerId(), track, from);
    }

    private void requireLegacyWrites() {
        if (!legacyWrites) throw KartRaceException.retired();
    }

    private JsonNode read(String body) {
        if (body == null || body.isBlank())
            throw KartRaceException.invalid(List.of(new FieldError("body", "요청 본문이 필요합니다.")));
        try {
            return reader.readValue(body);
        } catch (JacksonException e) {
            throw KartRaceException.invalid(List.of(new FieldError("body", "JSON 형식이 올바르지 않습니다.")));
        }
    }
}
