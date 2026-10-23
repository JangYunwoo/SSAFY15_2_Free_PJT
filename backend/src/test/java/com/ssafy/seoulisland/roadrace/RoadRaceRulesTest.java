package com.ssafy.seoulisland.roadrace;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceException;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceRequest;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** 도로 레이스 결과 검증 · 보상 · 해시 (DB 없이). */
class RoadRaceRulesTest {
    static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build();
    static final String RACE = "7a1c2b9e-1d2a-4c3b-9a8f-0e1d2c3b4a59";

    /** hongdae 를 체크포인트마다 2초씩 달린 완주. */
    static Map<String, Object> finished(String course) {
        RoadRaceCourses.Course c = RoadRaceCourses.get(course);
        List<BigDecimal> splits = new ArrayList<>();
        for (int i = 1; i <= c.checkpoints(); i++) splits.add(BigDecimal.valueOf(i * 2L));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", RACE);
        m.put("courseId", course);
        m.put("vehicleModelCode", "kei-common");
        m.put("finished", true);
        m.put("finishTime", splits.get(splits.size() - 1));
        m.put("splits", splits);
        m.put("returns", 0);
        m.put("offCourseTime", new BigDecimal("0.5"));
        return m;
    }

    static RoadRaceRequest ok(Object body) {
        return RoadRaceRules.parse(JSON.valueToTree(body));
    }

    static List<String> fields(Object body) {
        try {
            RoadRaceRules.parse(JSON.valueToTree(body));
        } catch (KartRaceException e) {
            assertThat(e.status()).isEqualTo(400);
            return e.fieldErrors().stream().map(FieldError::field).toList();
        }
        throw new AssertionError("검증을 통과하면 안 됩니다: " + body);
    }

    @Test
    void 코스_데이터는_shared_파일() {
        assertThat(RoadRaceCourses.all().keySet()).containsExactly("cityhall", "gangnam", "hongdae", "riverside", "grandtour");
        assertThat(RoadRaceCourses.all().values()).extracting(RoadRaceCourses.Course::favored)
                .containsExactlyInAnyOrder("SPORTS", "SEDAN", "KEI", "SUV", "KEI");
        assertThat(RoadRaceCourses.rules().maxWorldSpeed()).isPositive();
    }

    @Test
    void 정상_완주() {
        RoadRaceRequest r = ok(finished("hongdae"));
        assertThat(r.finished()).isTrue();
        assertThat(r.splits()).hasSize(6);
        assertThat(r.finishTime()).isEqualByComparingTo("12");
    }

    @Test
    void 체크포인트_수_순서_구간_최소시간_위반은_거절() {
        Map<String, Object> m = finished("hongdae");
        @SuppressWarnings("unchecked") List<BigDecimal> s = (List<BigDecimal>) m.get("splits");
        s.remove(2);
        assertThat(fields(m)).contains("splits");
        m = finished("hongdae");
        @SuppressWarnings("unchecked") List<BigDecimal> s2 = (List<BigDecimal>) m.get("splits");
        s2.set(2, new BigDecimal("3"));
        s2.set(3, new BigDecimal("2.5")); // 거꾸로
        assertThat(fields(m)).contains("splits");
        // 순간이동: 16m 구간을 0.1초에 (최고 45u/s 로도 0.35초)
        m = finished("hongdae");
        @SuppressWarnings("unchecked") List<BigDecimal> s3 = (List<BigDecimal>) m.get("splits");
        s3.set(1, s3.get(0).add(new BigDecimal("0.1")));
        assertThat(fields(m)).contains("splits");
    }

    @Test
    void 완주시간_불일치_제한시간_초과_벌점_모순은_거절() {
        Map<String, Object> m = finished("hongdae");
        m.put("finishTime", new BigDecimal("11.5"));
        assertThat(fields(m)).contains("finishTime");
        m = finished("hongdae");
        List<BigDecimal> late = new ArrayList<>();
        for (int i = 1; i <= 6; i++) late.add(BigDecimal.valueOf(i * 10L));
        m.put("splits", late);
        m.put("finishTime", new BigDecimal("60"));
        assertThat(fields(m)).contains("finishTime"); // 홍대 제한 45초
        m = finished("hongdae");
        m.put("returns", 5); // 벌점 15초 > 기록 12초
        assertThat(fields(m)).contains("returns");
    }

    @Test
    void 미완주_모양() {
        Map<String, Object> m = finished("hongdae");
        m.put("finished", false);
        assertThat(fields(m)).contains("splits", "finishTime");
        m.put("finishTime", null);
        @SuppressWarnings("unchecked") List<BigDecimal> s = (List<BigDecimal>) m.get("splits");
        s.subList(3, s.size()).clear();
        assertThat(ok(m).finished()).isFalse();
    }

    @Test
    void 모르는_코스_필드_모델코드는_거절() {
        assertThat(fields(with(finished("hongdae"), "courseId", "moon"))).containsExactly("courseId");
        assertThat(fields(with(finished("hongdae"), "coins", 9999))).contains("coins");
        assertThat(fields(with(finished("hongdae"), "vehicleModelCode", "KEI COMMON!"))).containsExactly("vehicleModelCode");
    }

    static Map<String, Object> with(Map<String, Object> m, String k, Object v) {
        m.put(k, v);
        return m;
    }

    @Test
    void 보상과_해시() {
        RoadRaceCourses.Course c = RoadRaceCourses.get("hongdae");
        assertThat(RoadRaceRules.reward(c, false, null)).isZero();
        // 기본 50 + min(25, ceil(45*0.75 - 12 = 21.75) = 22)
        assertThat(RoadRaceRules.reward(c, true, new BigDecimal("12"))).isEqualTo(72);
        assertThat(RoadRaceRules.reward(c, true, new BigDecimal("1"))).isEqualTo(75);
        assertThat(RoadRaceRules.reward(c, true, new BigDecimal("40"))).isEqualTo(50);
        RoadRaceRequest a = ok(finished("hongdae")), b = ok(finished("hongdae"));
        assertThat(RoadRaceRules.requestHash(a)).isEqualTo(RoadRaceRules.requestHash(b)).matches("[0-9a-f]{64}");
        assertThat(RoadRaceRules.requestHash(ok(with(finished("hongdae"), "returns", 1)))).isNotEqualTo(RoadRaceRules.requestHash(a));
    }
}
