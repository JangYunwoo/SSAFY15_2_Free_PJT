package com.ssafy.seoulisland.kart;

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
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceResponse;
import com.ssafy.seoulisland.kart.KartRaceDtos.TrackRecords;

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
 * POST /api/v1/kart-races   Idempotency-Key 필수 → 200 (첫 저장 replay=false, 재전송 replay=true)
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
    private final ObjectReader reader;

    public KartRaceController(KartRaceService races, JsonMapper json) {
        this.races = races;
        this.reader = json.readerFor(JsonNode.class)
                .with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .with(StreamReadFeature.STRICT_DUPLICATE_DETECTION);
    }

    @PostMapping("/kart-races")
    KartRaceResponse submit(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestBody(required = false) String body) {
        KartRaceService.requireKey(key);
        return races.submit(me.playerId(), key, KartRaceRules.parse(read(body)));
    }

    /** 내 트랙·모드별 최고 기록·최고 랩 (결과 화면 · 트랙 고르기 화면). */
    @GetMapping("/kart-races/records")
    TrackRecords records(@CurrentPlayer PlayerPrincipal me) {
        return races.records(me.playerId());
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
