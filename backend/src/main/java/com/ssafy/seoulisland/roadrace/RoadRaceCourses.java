package com.ssafy.seoulisland.roadrace;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 서울섬 오픈월드 도로 레이스 코스 규칙 (shared/road-race-courses.json — 프런트 roadRaceCourse.js 와 같은 파일).
 *
 * <p>서버는 지도 길찾기를 하지 않는다. 프런트 테스트가 지도에서 다시 계산해 맞춰 둔 값만 쓴다:
 * 체크포인트 수 · 구간 길이(m) · 제한 시간 · 보상 · 최고 속도(월드 u/s) · 복귀 벌점.
 */
public final class RoadRaceCourses {

    public record Course(String id, String name, String favored, int checkpoints, int timeLimit, int reward,
            List<BigDecimal> segments) {
    }

    public record Rules(BigDecimal maxWorldSpeed, BigDecimal returnPenalty) {
    }

    private static final Map<String, Course> COURSES;
    private static final Rules RULES;

    static {
        try (InputStream in = new ClassPathResource("road-race-courses.json").getInputStream()) {
            JsonNode root = JsonMapper.builder().build().readTree(in);
            RULES = new Rules(root.path("rules").path("maxWorldSpeed").decimalValue(),
                    root.path("rules").path("returnPenalty").decimalValue());
            Map<String, Course> out = new LinkedHashMap<>();
            for (JsonNode c : root.path("courses")) {
                List<BigDecimal> seg = new ArrayList<>();
                for (JsonNode s : c.path("segments")) seg.add(s.decimalValue());
                Course course = new Course(c.path("id").asString(), c.path("name").asString(),
                        c.path("favored").asString(), c.path("checkpoints").asInt(), c.path("timeLimit").asInt(),
                        c.path("reward").asInt(), List.copyOf(seg));
                if (course.checkpoints() < 2 || seg.size() != course.checkpoints() || course.timeLimit() <= 0)
                    throw new IllegalStateException("road-race-courses.json: invalid course " + course.id());
                out.put(course.id(), course);
            }
            COURSES = Collections.unmodifiableMap(out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private RoadRaceCourses() {
    }

    public static Course get(String id) {
        return id == null ? null : COURSES.get(id);
    }

    public static Map<String, Course> all() {
        return COURSES;
    }

    public static Rules rules() {
        return RULES;
    }
}
