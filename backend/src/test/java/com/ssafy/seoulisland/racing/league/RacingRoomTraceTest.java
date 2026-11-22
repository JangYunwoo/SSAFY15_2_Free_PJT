package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 5단계: 실제 AI 주행(브라우저 엔진, 20Hz 위치 — frontend scripts/racing-net-trace.mjs 로 만든 racing-room-trace.json)을 서버 방 판정으로 재생.
 * 진짜로 달린 차는 snap 없이(속도 상한 · 순간이동) 모든 구간을 세고(구간 반경 · 최소 시간) 완주해야 한다.
 */
class RacingRoomTraceTest {
    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);

    @Test
    void 실제_주행은_snap_없이_모든_구간을_세고_완주한다() throws Exception {
        JsonNode doc;
        try (InputStream in = getClass().getResourceAsStream("/racing-room-trace.json")) {
            doc = JsonMapper.builder().build().readTree(in);
        }
        assertThat(doc.path("runs").size()).isGreaterThanOrEqualTo(2);
        for (JsonNode run : doc.path("runs")) {
            String tier = run.path("tier").asString(), mapId = run.path("mapId").asString();
            var ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(RacingLeagueService.KST));
            assertThat(ref).as(mapId).isNotNull();
            RacingRoomMatch m = new RacingRoomMatch("TRACE1", "trace", "FRIENDLY", tier, mapId, ref, 1, 2, false, 0);
            int cars = run.path("cars").size();
            List<UUID> ids = new ArrayList<>();
            for (int i = 0; i < cars; i++) {
                UUID id = UUID.randomUUID();
                ids.add(id);
                m.join(id, "p" + i, run.path("car").asString(), "default", BALANCED, 0);
                m.attach(id, "s" + i, 0);
                m.ready(id, true);
            }
            m.start(ids.get(0), 0);
            for (UUID id : ids) m.loaded(id, 0);
            m.tick(m.startAt);
            List<double[]> reports = new ArrayList<>();
            for (int i = 0; i < cars; i++)
                for (JsonNode s : run.path("cars").get(i))
                    reports.add(new double[] { s.get(0).asDouble(), i, s.get(1).asDouble(), s.get(2).asDouble(), s.get(3).asDouble(), s.get(4).asDouble(), s.get(5).asDouble() });
            reports.sort(Comparator.comparingDouble(r -> r[0]));
            int[] seq = new int[cars];
            int snaps = 0;
            for (double[] r : reports) {
                int slot = (int) r[1];
                long now = m.startAt + (long) r[0];
                if (m.position(ids.get(slot), slot, ++seq[slot], new double[] { r[2], r[3], r[4] }, new double[] { 0, 0, 0, 1 },
                        new double[] { r[5], 0, r[6] }, 0, now) != null) snaps++;
                m.tick(now);
            }
            assertThat(snaps).as(mapId + " snaps").isZero();
            for (UUID id : ids) {
                var racer = m.players.get(id);
                assertThat(racer.splits).as(mapId + " sectors").hasSize(ref.sectors());
                assertThat(racer.finished).as(mapId + " finished").isTrue();
                assertThat(racer.flagged).isFalse();
            }
            assertThat(m.phase).isEqualTo("finished");
        }
    }

    /**
     * 2026-11-22 시연: 사람(0번 차)이 먼저 들어와도 방장 브라우저가 대신 달리는 서버 선수(1번 차, 시연 주민)는
     * 기다려서 완주 시간 · 순위를 받는다 (예전엔 사람이 들어오는 순간 미완주로 잘림).
     */
    @Test
    void 사람이_먼저_들어와도_서버_선수는_완주까지_기다린다() throws Exception {
        JsonNode doc;
        try (InputStream in = getClass().getResourceAsStream("/racing-room-trace.json")) {
            doc = JsonMapper.builder().build().readTree(in);
        }
        int checked = 0;
        for (JsonNode run : doc.path("runs")) {
            String tier = run.path("tier").asString(), mapId = run.path("mapId").asString();
            if (!mapId.startsWith("seoul-isl-kart-") || run.path("cars").size() < 2) continue;
            var ref = RacingLeagueData.resolve(tier, mapId, LocalDate.now(RacingLeagueService.KST));
            RacingRoomMatch m = new RacingRoomMatch("TRACE2", "trace", "ARCADE", tier, mapId, ref, 1, 4, false, 0);
            UUID host = UUID.randomUUID(), bot = UUID.randomUUID();
            m.join(host, "host", run.path("car").asString(), "default", BALANCED, 0);
            m.attach(host, "s0", 0);
            m.joinScriptedAgent(bot, "나현", 0);
            m.start(host, 0);
            m.loaded(host, 0);
            m.tick(m.startAt);
            List<double[]> reports = new ArrayList<>();
            for (int i = 0; i < 2; i++)
                for (JsonNode s : run.path("cars").get(i))
                    reports.add(new double[] { s.get(0).asDouble(), i, s.get(1).asDouble(), s.get(2).asDouble(), s.get(3).asDouble(), s.get(4).asDouble(), s.get(5).asDouble() });
            reports.sort(Comparator.comparingDouble(r -> r[0]));
            int[] seq = new int[2];
            for (double[] r : reports) {
                int slot = (int) r[1];
                long now = m.startAt + (long) r[0];
                m.position(host, slot, ++seq[slot], new double[] { r[2], r[3], r[4] }, new double[] { 0, 0, 0, 1 }, new double[] { r[5], 0, r[6] }, 0, now);
                m.tick(now);
            }
            var human = m.players.get(host);
            var driver = m.players.get(bot);
            assertThat(human.finished).as(mapId + " human").isTrue();
            assertThat(driver.finished).as(mapId + " bot finished").isTrue();
            assertThat(driver.finishTime).isGreaterThan(human.finishTime);
            assertThat(driver.rank).isEqualTo(2);
            assertThat(m.phase).isEqualTo("finished");
            checked++;
        }
        assertThat(checked).isGreaterThanOrEqualTo(5);
    }
}
