package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceRequest;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 카트 레이스 결과 검증 · 보상 공식 · 정본 해시 (DB 없이). */
class KartRaceRulesTest {
    static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build();
    static final String RACE = "6f1c2b9e-1d2a-4c3b-9a8f-0e1d2c3b4a59";

    static Map<String, Object> completed() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", RACE);
        m.put("vehicleId", null);
        m.put("difficulty", "NORMAL");
        m.put("inputMode", "KEYBOARD");
        m.put("finishRank", 1);
        m.put("finishTime", new BigDecimal("91.234"));
        m.put("bestLapTime", new BigDecimal("29.812"));
        m.put("completedLaps", 3);
        m.put("checkpointCount", 24);
        m.put("driftCount", 9);
        m.put("boostCount", 7);
        m.put("offroadTime", new BigDecimal("1.45"));
        m.put("dnf", false);
        return m;
    }

    static Map<String, Object> dnf(int laps, int checkpoints, Object bestLap) {
        Map<String, Object> m = completed();
        m.put("dnf", true);
        m.put("finishRank", null);
        m.put("finishTime", null);
        m.put("completedLaps", laps);
        m.put("checkpointCount", checkpoints);
        m.put("bestLapTime", bestLap);
        return m;
    }

    static Map<String, Object> with(Map<String, Object> m, String k, Object v) {
        m.put(k, v);
        return m;
    }

    static JsonNode node(Object body) {
        return JSON.valueToTree(body);
    }

    static KartRaceRequest ok(Map<String, Object> body) {
        return KartRaceRules.parse(node(body));
    }

    static List<FieldError> errors(Object body) {
        try {
            KartRaceRules.parse(node(body));
        } catch (KartRaceException e) {
            assertThat(e.code()).isEqualTo("INVALID_RACE_RESULT");
            assertThat(e.status()).isEqualTo(400);
            return e.fieldErrors();
        }
        throw new AssertionError("검증을 통과하면 안 됩니다: " + body);
    }

    static void rejects(Object body, String field) {
        assertThat(errors(body)).extracting(FieldError::field).contains(field);
    }

    @Test
    void 완주_정상() {
        KartRaceRequest r = ok(completed());
        assertThat(r.finishTime()).isEqualByComparingTo("91.234");
        assertThat(r.offroadTime()).isEqualTo(new BigDecimal("1.450"));
        assertThat(r.vehicleId()).isNull();
        assertThat(r.raceId().toString()).isEqualTo(RACE);
    }

    @ParameterizedTest
    @CsvSource({"0,0", "0,8", "1,8", "1,16", "2,16", "2,24"})
    void DNF_체크포인트_경계(int laps, int checkpoints) {
        KartRaceRequest r = ok(dnf(laps, checkpoints, laps == 0 ? null : new BigDecimal("31.5")));
        assertThat(r.dnf()).isTrue();
    }

    @ParameterizedTest
    @CsvSource({"0,9", "1,7", "1,17", "2,15", "2,25"})
    void DNF_체크포인트_범위_밖(int laps, int checkpoints) {
        rejects(dnf(laps, checkpoints, laps == 0 ? null : new BigDecimal("31.5")), "checkpointCount");
    }

    @Test
    void DNF_바퀴수_3이면_거절() {
        rejects(dnf(3, 24, new BigDecimal("30")), "completedLaps");
    }

    @Test
    void DNF_순위나_시간이_있으면_거절() {
        rejects(with(dnf(1, 10, new BigDecimal("30")), "finishRank", 2), "finishRank");
        rejects(with(dnf(1, 10, new BigDecimal("30")), "finishTime", 100), "finishTime");
    }

    @Test
    void DNF_최고랩은_한바퀴_이상일_때만() {
        rejects(dnf(0, 3, new BigDecimal("30")), "bestLapTime");
        rejects(dnf(1, 10, null), "bestLapTime");
        rejects(dnf(1, 10, 0), "bestLapTime");
    }

    @Test
    void 완주_체크포인트_23_거절() {
        rejects(with(completed(), "checkpointCount", 23), "checkpointCount");
    }

    @Test
    void 완주_바퀴수_2_거절() {
        rejects(with(completed(), "completedLaps", 2), "completedLaps");
    }

    @Test
    void 순위_범위() {
        rejects(with(completed(), "finishRank", 5), "finishRank");
        rejects(with(completed(), "finishRank", 0), "finishRank");
        rejects(with(completed(), "finishRank", null), "finishRank");
        assertThat(ok(with(completed(), "finishRank", 4)).finishRank()).isEqualTo(4);
    }

    @Test
    void 완주_시간_범위() {
        rejects(with(completed(), "finishTime", 0), "finishTime");
        rejects(with(completed(), "finishTime", 301), "finishTime");
        rejects(with(completed(), "finishTime", new BigDecimal("300.001")), "finishTime");
        rejects(with(completed(), "finishTime", new BigDecimal("-5")), "finishTime");
        rejects(with(completed(), "finishTime", null), "finishTime");
        assertThat(ok(with(completed(), "finishTime", 300)).finishTime()).isEqualByComparingTo("300");
    }

    @Test
    void 완주_최고랩은_필수이고_완주시간_이하() {
        rejects(with(completed(), "bestLapTime", null), "bestLapTime");
        rejects(with(completed(), "bestLapTime", 0), "bestLapTime");
        rejects(with(completed(), "bestLapTime", new BigDecimal("91.235")), "bestLapTime");
        assertThat(ok(with(completed(), "bestLapTime", new BigDecimal("91.234"))).bestLapTime()).isEqualByComparingTo("91.234");
    }

    @Test
    void 횟수와_오프로드_범위() {
        rejects(with(completed(), "driftCount", -1), "driftCount");
        rejects(with(completed(), "driftCount", 1001), "driftCount");
        rejects(with(completed(), "boostCount", -1), "boostCount");
        rejects(with(completed(), "boostCount", 1001), "boostCount");
        rejects(with(completed(), "offroadTime", -0.1), "offroadTime");
        rejects(with(completed(), "offroadTime", 300.5), "offroadTime");
        assertThat(ok(with(with(completed(), "driftCount", 1000), "boostCount", 0)).driftCount()).isEqualTo(1000);
    }

    @Test
    void 열거형_UUID_타입_오류() {
        rejects(with(completed(), "difficulty", "HARD"), "difficulty");
        rejects(with(completed(), "difficulty", "normal"), "difficulty");
        rejects(with(completed(), "inputMode", "GAMEPAD"), "inputMode");
        rejects(with(completed(), "inputMode", 1), "inputMode");
        rejects(with(completed(), "raceId", "not-a-uuid"), "raceId");
        rejects(with(completed(), "raceId", null), "raceId");
        rejects(with(completed(), "vehicleId", "bad id!"), "vehicleId");
        rejects(with(completed(), "finishRank", 1.5), "finishRank");
        rejects(with(completed(), "finishRank", "1"), "finishRank");
        rejects(with(completed(), "finishTime", "91.2"), "finishTime");
        rejects(with(completed(), "dnf", "false"), "dnf");
        rejects(with(completed(), "completedLaps", 3_000_000_000L), "completedLaps");
        rejects(with(completed(), "offroadTime", new BigDecimal("1e400")), "offroadTime");
    }

    @Test
    void 클라이언트가_정한_보상이나_시각은_받지_않는다() {
        rejects(with(completed(), "coins", 9999), "coins");
        rejects(with(completed(), "createdAt", "2020-01-01T00:00:00Z"), "createdAt");
        rejects(with(completed(), "rewardEligible", true), "rewardEligible");
        rejects(List.of(1, 2), "body");
    }

    @Test
    void 여러_오류를_한번에_알려준다() {
        Map<String, Object> m = with(with(completed(), "checkpointCount", 23), "driftCount", 1001);
        assertThat(errors(m)).extracting(FieldError::field).contains("checkpointCount", "driftCount");
    }

    @Test
    void 차량_id_UUID는_소문자로_맞춘다() {
        KartRaceRequest r = ok(with(completed(), "vehicleId", "6F1C2B9E-1D2A-4C3B-9A8F-0E1D2C3B4A59"));
        assertThat(r.vehicleId()).isEqualTo("6f1c2b9e-1d2a-4c3b-9a8f-0e1d2c3b4a59");
    }

    // --- 보상 ----------------------------------------------------------------

    @ParameterizedTest
    @CsvSource({"1,120", "2,80", "3,50", "4,30"})
    void 순위_보상_150초_이상은_보너스_없음(int rank, long coins) {
        assertThat(KartRaceRules.reward(false, rank, new BigDecimal("150"))).isEqualTo(coins);
        assertThat(KartRaceRules.reward(false, rank, new BigDecimal("200.5"))).isEqualTo(coins);
        assertThat(KartRaceRules.reward(false, rank, new BigDecimal("300"))).isEqualTo(coins);
    }

    @Test
    void 시간_보너스는_올림() {
        assertThat(KartRaceRules.reward(false, 2, new BigDecimal("118.420"))).isEqualTo(80 + 32);
        assertThat(KartRaceRules.reward(false, 1, new BigDecimal("149.999"))).isEqualTo(120 + 1);
        assertThat(KartRaceRules.reward(false, 1, new BigDecimal("100"))).isEqualTo(120 + 50);
        assertThat(KartRaceRules.reward(false, 1, new BigDecimal("0.001"))).isEqualTo(120 + 150);
        assertThat(KartRaceRules.reward(false, 4, new BigDecimal("91.234"))).isEqualTo(30 + 59);
    }

    @Test
    void DNF는_0() {
        assertThat(KartRaceRules.reward(true, null, null)).isZero();
    }

    /** 13번 정할 것 #10: 혼자 그랑프리 = 순위 코인 없이 시간 보너스만, 시간은 서버 하한으로 묶는다 */
    @Test
    void 혼자_그랑프리는_순위_무시_시간은_서버_하한() {
        var gp = KartRaceDtos.Mode.GRAND_PRIX;
        BigDecimal t = new BigDecimal("100");
        assertThat(KartRaceRules.soloReward(gp, false, 1, t, null, false)).isEqualTo(50);
        assertThat(KartRaceRules.soloReward(gp, false, 4, t, null, false)).as("화면이 보낸 순위는 냥을 바꾸지 않는다").isEqualTo(50);
        assertThat(KartRaceRules.soloReward(gp, false, 1, new BigDecimal("80"), t, false)).as("줄여 보낸 시간 → 서버 하한").isEqualTo(50);
        assertThat(KartRaceRules.soloReward(gp, false, 1, new BigDecimal("120"), t, false)).as("하한보다 느린 화면 시간은 그대로").isEqualTo(30);
        assertThat(KartRaceRules.soloReward(gp, false, 1, t, null, true)).as("롤백 플래그 = 예전 순위 코인").isEqualTo(120 + 50);
        assertThat(KartRaceRules.soloReward(gp, true, null, null, t, false)).isZero();
        assertThat(KartRaceRules.soloReward(KartRaceDtos.Mode.TIME_ATTACK, false, 1, t, null, false)).isZero();
    }

    // --- 정본 해시 -------------------------------------------------------------

    @Test
    void 같은_값이면_표기가_달라도_해시가_같다() {
        KartRaceRequest a = ok(with(completed(), "finishTime", new BigDecimal("91.2")));
        KartRaceRequest b = ok(with(completed(), "finishTime", new BigDecimal("91.200")));
        KartRaceRequest c = ok(with(with(completed(), "finishTime", new BigDecimal("91.2")), "raceId", RACE.toUpperCase()));
        assertThat(KartRaceRules.requestHash(a)).isEqualTo(KartRaceRules.requestHash(b))
                .isEqualTo(KartRaceRules.requestHash(c)).matches("[0-9a-f]{64}");
        KartRaceRequest d = ok(with(completed(), "driftCount", 10));
        assertThat(KartRaceRules.requestHash(d)).isNotEqualTo(KartRaceRules.requestHash(ok(completed())));
    }

    @Test
    void 키가_없거나_형식이_틀리면_거절() {
        assertThatThrownBy(() -> KartRaceService.requireKey(null)).isInstanceOf(KartRaceException.class);
        assertThatThrownBy(() -> KartRaceService.requireKey("bad key")).isInstanceOf(KartRaceException.class);
        KartRaceService.requireKey("6f1c2b9e-1d2a-4c3b-9a8f-0e1d2c3b4a59");
    }
}
