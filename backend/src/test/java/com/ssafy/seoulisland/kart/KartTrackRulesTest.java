package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceRequest;
import com.ssafy.seoulisland.kart.KartRaceDtos.Mode;

/** 15단계: 트랙·모드 검증 · 트랙별 최소 랩 시간 · 모드별 보상 · 예전 요청 해시 호환 (DB 없이). */
class KartTrackRulesTest {

    static Map<String, Object> on(String track, String mode) {
        Map<String, Object> m = KartRaceRulesTest.completed();
        m.put("trackId", track);
        m.put("mode", mode);
        return m;
    }

    static List<String> fields(Object body) {
        return KartRaceRulesTest.errors(body).stream().map(FieldError::field).toList();
    }

    @Test
    void 트랙_정의는_shared_파일에서_읽는다() {
        assertThat(KartTracks.all().keySet()).containsExactly("rookie", "technical", "speed");
        for (KartTracks.Track t : KartTracks.all().values()) {
            assertThat(t.laps()).isEqualTo(3);
            assertThat(t.checkpoints()).isEqualTo(8);
            assertThat(t.totalCheckpoints()).isEqualTo(KartRaceRules.CHECKPOINTS);
            assertThat(t.minLapSeconds()).isPositive();
        }
        assertThat(KartTracks.get("nope")).isNull();
    }

    @Test
    void 트랙과_모드가_없으면_초보_코스_그랑프리() {
        KartRaceRequest r = KartRaceRulesTest.ok(KartRaceRulesTest.completed());
        assertThat(r.trackId()).isEqualTo("rookie");
        assertThat(r.mode()).isEqualTo(Mode.GRAND_PRIX);
        assertThat(r.legacy()).isTrue();
        KartRaceRequest n = KartRaceRulesTest.ok(on(null, null));
        assertThat(n.trackId()).isEqualTo("rookie");
        assertThat(n.mode()).isEqualTo(Mode.GRAND_PRIX);
    }

    @Test
    void 트랙과_모드를_읽는다() {
        KartRaceRequest r = KartRaceRulesTest.ok(on("technical", "TIME_ATTACK"));
        assertThat(r.trackId()).isEqualTo("technical");
        assertThat(r.mode()).isEqualTo(Mode.TIME_ATTACK);
        assertThat(r.legacy()).isFalse();
    }

    @Test
    void 없는_트랙_연습_모드_대소문자_틀림은_거절() {
        assertThat(fields(on("moon", "GRAND_PRIX"))).containsExactly("trackId");
        assertThat(fields(on("Speed", "GRAND_PRIX"))).containsExactly("trackId");
        assertThat(fields(on("speed", "PRACTICE"))).containsExactly("mode"); // 연습은 저장 대상이 아님
        assertThat(fields(on(null, "time_attack"))).containsExactly("mode");
        assertThat(fields(KartRaceRulesTest.with(on("speed", null), "mode", 3))).containsExactly("mode");
    }

    @Test
    void 타임어택_완주는_1위만() {
        Map<String, Object> m = on("speed", "TIME_ATTACK");
        m.put("finishRank", 2);
        assertThat(fields(m)).containsExactly("finishRank");
        m.put("finishRank", 1);
        KartRaceRulesTest.ok(m);
    }

    @Test
    void 트랙_최소_랩보다_짧은_랩과_완주_시간은_거절() {
        // speed 최소 랩 8초 · rookie 5초
        Map<String, Object> m = on("speed", "GRAND_PRIX");
        m.put("bestLapTime", new BigDecimal("7.999"));
        assertThat(fields(m)).containsExactly("bestLapTime");
        m.put("bestLapTime", new BigDecimal("8"));
        m.put("finishTime", new BigDecimal("23.999"));
        assertThat(fields(m)).containsExactly("finishTime");
        m.put("finishTime", new BigDecimal("24"));
        KartRaceRulesTest.ok(m);
        Map<String, Object> rookie = on("rookie", "GRAND_PRIX");
        rookie.put("bestLapTime", new BigDecimal("5"));
        rookie.put("finishTime", new BigDecimal("15"));
        KartRaceRulesTest.ok(rookie);
        // DNF 도 1바퀴 이상이면 최소 랩 검사
        Map<String, Object> dnf = KartRaceRulesTest.dnf(1, 10, new BigDecimal("4.9"));
        assertThat(fields(dnf)).containsExactly("bestLapTime");
    }

    @Test
    void 보상은_그랑프리만() {
        BigDecimal t = new BigDecimal("100");
        assertThat(KartRaceRules.reward(Mode.GRAND_PRIX, false, 1, t)).isEqualTo(170);
        assertThat(KartRaceRules.reward(Mode.TIME_ATTACK, false, 1, t)).isZero();
        assertThat(KartRaceRules.reward(Mode.GRAND_PRIX, true, null, null)).isZero();
    }

    @Test
    void 초보_코스_그랑프리_해시는_예전과_같고_다른_트랙_모드는_다르다() {
        KartRaceRequest legacy = KartRaceRulesTest.ok(KartRaceRulesTest.completed());
        KartRaceRequest explicit = KartRaceRulesTest.ok(on("rookie", "GRAND_PRIX"));
        assertThat(KartRaceRules.canonical(legacy)).startsWith("kart-race-v1|");
        assertThat(KartRaceRules.requestHash(explicit)).isEqualTo(KartRaceRules.requestHash(legacy));
        // 예전 13개 필드 생성자도 같은 해시
        KartRaceRequest ctor = new KartRaceRequest(legacy.raceId(), legacy.vehicleId(), legacy.difficulty(),
                legacy.inputMode(), legacy.finishRank(), legacy.finishTime(), legacy.bestLapTime(),
                legacy.completedLaps(), legacy.checkpointCount(), legacy.driftCount(), legacy.boostCount(),
                legacy.offroadTime(), legacy.dnf());
        assertThat(KartRaceRules.requestHash(ctor)).isEqualTo(KartRaceRules.requestHash(legacy));
        KartRaceRequest speed = KartRaceRulesTest.ok(on("speed", "GRAND_PRIX"));
        KartRaceRequest ta = KartRaceRulesTest.ok(on("rookie", "TIME_ATTACK"));
        assertThat(KartRaceRules.canonical(speed)).startsWith("kart-race-v2|").endsWith("|speed|GRAND_PRIX");
        assertThat(KartRaceRules.requestHash(speed)).isNotEqualTo(KartRaceRules.requestHash(legacy))
                .isNotEqualTo(KartRaceRules.requestHash(ta));
    }
}
