package com.ssafy.seoulisland.roadrace;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceException;
import com.ssafy.seoulisland.kart.KartRaceService;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.CourseRecords;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceResponse;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.StartRequest;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.StartResponse;

import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

/**
 * 서울섬 오픈월드 도로 레이스 (회원).
 * <pre>
 * POST /api/v1/road-races/start    { raceId, courseId } → 200 { raceId, startedAt } (출발 티켓 · 카운트다운 시작 때)
 * POST /api/v1/road-races          Idempotency-Key 필수 → 200 (같은 raceId·본문 재전송은 replay=true, 다른 본문 409)
 * GET  /api/v1/road-races/records  내 코스별 최고 기록
 * </pre>
 * 결과는 출발 티켓이 있는 판만 받는다. 티켓이 없거나 · 남의 것 · 다른 코스 · 이미 썼거나 · 기록 시간이 출발 뒤 지난 서버 시간과
 * 맞지 않으면 409 (RACE_NOT_STARTED · RACE_TOO_FAST · RACE_TOO_SLOW · RACE_EXPIRED).
 */
@RestController
@RequestMapping("/api/v1")
public class RoadRaceController {
    private final RoadRaceService races;
    private final ObjectReader reader;

    public RoadRaceController(RoadRaceService races, JsonMapper json) {
        this.races = races;
        this.reader = json.readerFor(JsonNode.class).with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .with(StreamReadFeature.STRICT_DUPLICATE_DETECTION);
    }

    @PostMapping("/road-races/start")
    StartResponse start(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) StartRequest body) {
        return races.start(me.playerId(), body);
    }

    @PostMapping("/road-races")
    RoadRaceResponse submit(@CurrentPlayer PlayerPrincipal me, @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestBody(required = false) String body) {
        KartRaceService.requireKey(key);
        return races.submit(me.playerId(), key, RoadRaceRules.parse(read(body)));
    }

    @GetMapping("/road-races/records")
    CourseRecords records(@CurrentPlayer PlayerPrincipal me) {
        return races.records(me.playerId());
    }

    private JsonNode read(String body) {
        if (body == null || body.isBlank()) throw KartRaceException.invalid(List.of(new FieldError("body", "요청 본문이 필요합니다.")));
        try {
            return reader.readValue(body);
        } catch (JacksonException e) {
            throw KartRaceException.invalid(List.of(new FieldError("body", "JSON 형식이 올바르지 않습니다.")));
        }
    }
}
