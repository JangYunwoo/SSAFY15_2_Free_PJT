package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcChatServiceTest.lines;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.press;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.reply;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeLlm;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 동행 세션 (설계 10-4 · 실시간 동기화 S6): 알림은 섬 모두에게 · owner 만 주민 자세를 보냄 · 섬을 걷는 동행은 주민마다 하나 · owner 가 섬을 나가면 끝 */
class NpcCompanionsTest {

    static PlayerPrincipal player(String name) {
        return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), name);
    }

    /** 처음 보는 사람 [따라와] 낯가림(refuse.shy, 씨앗 난수)에 안 걸리는 회원 — 무작위 id 라 걸리면 테스트가 가끔 깨졌다 */
    static PlayerPrincipal shyless(NpcChatService s, String npc) {
        PlayerPrincipal p = player("에이");
        while (s.state().refuse(s.state().now(npc), p.playerId(), NpcAction.FOLLOW, "").isPresent()) {
            p = player("에이");
        }
        return p;
    }

    /** 사람마다 받은 알림을 모으는 섬. together: 그 사람과 같이 있는 회원 (차 · 방 · 옆) — radius 0 이면 car 만 */
    static final class Stage implements NpcStage {
        final List<Map<String, Object>> announced = new ArrayList<>();
        final Map<UUID, List<Map<String, Object>>> told = new HashMap<>();
        final Map<UUID, Set<UUID>> near = new HashMap<>();
        final Map<UUID, Set<UUID>> car = new HashMap<>();
        final Set<UUID> away = new HashSet<>();
        final Map<UUID, String> names = new HashMap<>();

        @Override
        public void announce(Map<String, Object> msg) {
            if (!msg.containsKey("hold")) {
                announced.add(msg);
            }
        }

        @Override
        public void tell(UUID playerId, Map<String, Object> msg) {
            told.computeIfAbsent(playerId, k -> new ArrayList<>()).add(msg);
        }

        @Override
        public String residentIdOf(UUID playerId) {
            return away.contains(playerId) ? null : "r-" + playerId.toString().substring(0, 4);
        }

        @Override
        public String nameOf(UUID playerId) {
            return names.get(playerId);
        }

        @Override
        public int population() {
            return 4;
        }

        @Override
        public Set<UUID> companionsOf(UUID playerId, double radius) {
            Set<UUID> out = new HashSet<>(car.getOrDefault(playerId, Set.of()));
            if (radius > 0) {
                out.addAll(near.getOrDefault(playerId, Set.of()));
            }
            return out;
        }

        /** 섬 모두에게 간 알림 중 이 칸이 있는 것 */
        List<Map<String, Object>> with(String key) {
            return announced.stream().filter(m -> m.containsKey(key)).toList();
        }
    }

    static final JsonMapper JSON = JsonMapper.builder().build();

    static JsonNode pose(String code, double x, double z) {
        return JSON.readTree("{\"t\":\"npc.pose\",\"code\":\"" + code + "\",\"ts\":1234,\"x\":" + x + ",\"z\":" + z + ",\"yaw\":0.5,\"a\":\"walk\"}");
    }

    static String rid(PlayerPrincipal p) {
        return "r-" + p.playerId().toString().substring(0, 4);
    }

    @Test
    @DisplayName("동행 알림 · 동행 중 말은 섬 모두에게 (옆에 없던 사람도) · 누가 말 걸어도 안 멈춤 · 다른 사람에겐 '○○랑 같이 가는 중' 고정 대사")
    void announcesToEveryone() {
        Stage stage = new Stage();
        FakeLlm llm = new FakeLlm(m -> reply("happy", "none", "", "응, 가자."));
        NpcChatService s = service(llm, true, 100, stage);
        PlayerPrincipal a = player("에이"), b = player("비"), c = player("씨");
        stage.names.put(a.playerId(), "철수");
        stage.near.put(a.playerId(), Set.of(b.playerId())); // B 는 A 옆에서 같이 걷던 사람

        NpcChatService.ActReply walk = s.act(a, "rangi", press("go_walk", "namsan"));
        assertThat(walk.ok()).isTrue();
        assertThat(stage.told).as("한 사람에게만 보내지 않음").isEmpty();
        assertThat(stage.with("companion")).singleElement().satisfies(m -> assertThat(m).containsEntry("act", "go_to")
                .containsEntry("place", "namsan").containsEntry("companion", "start").containsEntry("seq", walk.seq()).containsEntry("from", rid(a)));
        assertThat(s.companionOf("rangi", b.playerId()).owner()).as("일행은 그대로 (친밀도)").isEqualTo(a.playerId());

        // 동행 중 owner 의 말도 섬 모두에게
        s.chat(a, "rangi", say("남산 좋다"));
        assertThat(stage.with("say")).hasSize(1);
        // 누가 말을 걸어도 멈추지 않음 (모든 화면에서 owner 와 같이 걷는 중)
        assertThat(s.hold(b, "rangi").held()).isFalse();
        assertThat(s.hold(c, "rangi").held()).isFalse();
        // C 에겐 LLM 없이 고정 대사
        int calls = llm.calls.size();
        NpcChatService.ChatReply busy = s.chat(c, "rangi", say("안녕"));
        assertThat(busy.speech()).startsWith("지금 철수랑 같이 가는 중이야");
        assertThat(llm.calls).hasSize(calls);
        assertThat(stage.with("say").getLast()).containsEntry("say", busy.speech());

        // 일행은 따로 같이 가기를 못 누름 · 다른 사람도 못 누름 (섬을 걷는 동행은 하나)
        assertThat(s.act(b, "rangi", press("go_walk", "gyeongbok")).speech()).isIn(lines("rangi", "refuse.together"));
        NpcChatService.ActReply other = s.act(c, "rangi", press("go_walk", "gyeongbok"));
        assertThat(other.ok()).isFalse();
        assertThat(other.speech()).isIn(lines("rangi", "refuse.busy"));

        // [그래, 가 봐] → 모두에게 끝 (마지막 자세 + 서버 시각) · owner · 일행 친밀도 +5
        assertThat(s.pose(a.playerId(), pose("rangi", 10.5, -3.25))).isTrue();
        NpcChatService.ActReply back = s.act(a, "rangi", press("go_back", null));
        assertThat(back.ok()).isTrue();
        Map<String, Object> end = stage.with("companion").getLast();
        assertThat(end).containsEntry("companion", "end").containsEntry("act", "go_home").containsEntry("seq", back.seq())
                .containsEntry("x", 10.5).containsEntry("z", -3.25).containsKey("at");
        assertThat((String) end.get("say")).isIn(lines("rangi", "button.leave"));
        assertThat(stage.told).isEmpty();
        assertThat(s.bonds().load(b.playerId(), "rangi").score()).isEqualTo(5);
        assertThat(s.companionOf("rangi", b.playerId())).isNull();
        assertThat(s.pose(a.playerId(), pose("rangi", 1, 1))).as("끝난 뒤엔 안 받음").isFalse();
    }

    @Test
    @DisplayName("npc.pose: 그 동행의 owner 것만 받고 (일행 · 지나가던 사람 · 다른 주민은 거절) 0.08초에 한 번까지 모두에게 나눠 줌 · 늦게 들어온 화면은 계획표와 같이 받음")
    void poseFromOwnerOnly() {
        Stage stage = new Stage();
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage, memory);
        PlayerPrincipal a = player("에이"), b = player("비"), c = player("씨");
        stage.car.put(a.playerId(), Set.of(b.playerId()));
        assertThat(s.pose(a.playerId(), pose("rangi", 1, 2))).as("동행 전").isFalse();
        assertThat(s.act(a, "rangi", press("go_ride", "myeongdong")).ok()).isTrue();

        assertThat(s.pose(b.playerId(), pose("rangi", 5, 5))).as("일행").isFalse();
        assertThat(s.pose(c.playerId(), pose("rangi", 5, 5))).as("지나가던 사람").isFalse();
        assertThat(s.pose(a.playerId(), pose("mongsil", 5, 5))).as("다른 주민").isFalse();
        assertThat(s.pose(a.playerId(), JSON.readTree("{\"code\":\"rangi\",\"x\":\"bad\",\"z\":1}"))).as("이상한 값").isFalse();
        assertThat(stage.with("pose")).isEmpty();

        assertThat(s.pose(a.playerId(), JSON.readTree("{\"code\":\"rangi\",\"ts\":77,\"x\":1.234,\"z\":2,\"yaw\":0.5,\"a\":\"walk\",\"on\":\"" + rid(a) + "\"}"))).isTrue();
        assertThat(stage.with("pose")).singleElement().satisfies(m -> {
            assertThat(m).containsEntry("t", "npc").containsEntry("code", "rangi");
            @SuppressWarnings("unchecked")
            Map<String, Object> p = (Map<String, Object>) m.get("pose");
            assertThat(p).containsEntry("ts", 77).containsEntry("x", 1.23).containsEntry("z", 2.0).containsEntry("on", rid(a));
        });
        assertThat(s.pose(a.playerId(), pose("rangi", 1.5, 2))).as("너무 잦음: 받기만 함").isTrue();
        assertThat(stage.with("pose")).hasSize(1);
        memory.now = memory.now.plusMillis(100);
        s.pose(a.playerId(), pose("rangi", 2, 2));
        assertThat(stage.with("pose")).hasSize(2);

        // 늦게 들어온 화면: 계획표에 동행 + 마지막 자세
        @SuppressWarnings("unchecked")
        Map<String, Map<String, Object>> wire = (Map<String, Map<String, Object>>) s.plan(null).get("companions");
        assertThat(wire.get("rangi")).containsEntry("from", rid(a)).containsEntry("act", "ride").containsEntry("x", 2.0).containsEntry("z", 2.0);
    }

    @Test
    @DisplayName("세션 중에 owner 차에 탄 사람도 일행이 됨 (같이 다녀온 친밀도) · 걸어서 옆에 온 사람은 안 넣음 · 따로 알림 없음 (이미 모두가 봄)")
    void carMateJoinsMidway() {
        Stage stage = new Stage();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage);
        PlayerPrincipal a = player("에이"), b = player("비"), c = player("씨");
        NpcChatService.ActReply ride = s.act(a, "rangi", press("go_ride", "myeongdong"));
        assertThat(ride.ok()).isTrue();

        stage.near.put(a.playerId(), Set.of(c.playerId()));
        stage.car.put(a.playerId(), Set.of(b.playerId()));
        int seen = stage.announced.size();
        s.companionTick();
        assertThat(s.companionOf("rangi", b.playerId())).isNotNull();
        assertThat(s.companionOf("rangi", c.playerId())).isNull();
        assertThat(stage.announced).hasSize(seen);
        assertThat(stage.told).isEmpty();
    }

    @Test
    @DisplayName("섬을 걷는 동행은 주민마다 하나 · 둘째는 refuse.busy (김싸피 · 몽실 사장) · 다른 주민은 따로 · 끝나면 다시 됨")
    void oneWalkingCompanionPerNpc() {
        for (String code : List.of("rangi", "mongsil")) {
            Stage stage = new Stage();
            NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage);
            PlayerPrincipal first = player("주민");
            assertThat(s.act(first, code, press("go_ride", "gyeongbok")).ok()).as(code).isTrue();
            PlayerPrincipal late = player("늦은이");
            NpcChatService.ActReply busy = s.act(late, code, press("go_ride", "gyeongbok"));
            assertThat(busy.ok()).as(code).isFalse();
            assertThat(busy.walk()).isEqualTo("none");
            assertThat(busy.speech()).as(code).isIn(lines(code, "refuse.busy"));
            String other = "rangi".equals(code) ? "mongsil" : "rangi";
            assertThat(s.act(late, other, press("go_ride", "gyeongbok")).ok()).as("다른 주민은 따로 셈").isTrue();

            s.act(first, code, press("go_back", null));
            s.act(late, other, press("go_back", null));
            assertThat(s.act(late, code, press("go_ride", "gyeongbok")).ok()).as(code + " 끝난 뒤").isTrue();
        }
    }

    @Test
    @DisplayName("owner 가 섬을 나가면 세션이 끝나고 모두에게 마지막 자세로 끝 알림 (친밀도 없음) · 시간이 다 되면 끝 (+5)")
    void ownerLeavesEndsSession() {
        Stage stage = new Stage();
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage, memory);
        PlayerPrincipal a = shyless(s, "rangi"), b = player("비");
        stage.near.put(a.playerId(), Set.of(b.playerId()));
        assertThat(s.act(a, "rangi", press("follow", null)).ok()).isTrue();
        assertThat(s.companionOf("rangi", b.playerId())).isNotNull();
        assertThat(s.pose(a.playerId(), pose("rangi", 7, 8))).isTrue();

        stage.away.add(a.playerId());
        s.memberLeft(a.playerId());
        assertThat(s.companionOf("rangi", a.playerId())).isNull();
        assertThat(s.companionOf("rangi", b.playerId())).isNull();
        Map<String, Object> end = stage.with("companion").getLast();
        assertThat(end).containsEntry("companion", "end").containsEntry("why", "left").containsEntry("from", null)
                .containsEntry("x", 7.0).containsEntry("z", 8.0).containsEntry("at", memory.now.toEpochMilli());
        assertThat((String) end.get("say")).isIn(lines("rangi", "button.leave"));
        assertThat(s.bonds().load(a.playerId(), "rangi").score()).isZero();
        int seen = stage.announced.size();
        s.memberLeft(a.playerId());
        s.sweep();
        assertThat(stage.announced).as("한 번만 끝냄").hasSize(seen);

        // 섬 떠남 알림을 놓쳐도 sweep 이 정리
        stage.away.clear();
        assertThat(s.act(a, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        stage.away.add(a.playerId());
        s.sweep();
        assertThat(s.companionOf("rangi", a.playerId())).isNull();

        // 시간이 다 됨 → 끝 알림 + 친밀도 +5 (실제 5분 = 섬 7시간쯤 뒤라 마지막에). 자세가 없었으면 x · z 없이
        stage.away.clear();
        assertThat(s.act(a, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        memory.now = memory.now.plus(NpcChatService.WALK_FOR).plusSeconds(1);
        s.sweep();
        assertThat(stage.with("companion").getLast()).containsEntry("companion", "end").containsEntry("why", "timeout").doesNotContainKey("x");
        assertThat(s.bonds().load(a.playerId(), "rangi").score()).isEqualTo(5);
    }

    @Test
    @DisplayName("고정 대사 이름 뒤 조사: 받침 있으면 '이랑', 없으면 '랑', 이름 없으면 '다른 친구'")
    void withLineParticle() {
        assertThat(NpcChatService.withLine("철수")).startsWith("지금 철수랑 ");
        assertThat(NpcChatService.withLine("민준")).startsWith("지금 민준이랑 ");
        assertThat(NpcChatService.withLine("Bob")).startsWith("지금 Bob랑 ");
        assertThat(NpcChatService.withLine(null)).startsWith("지금 다른 친구랑 ");
    }
}
