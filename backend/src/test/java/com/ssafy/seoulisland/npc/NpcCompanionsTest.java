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

/** 동행 세션 (설계 10-4): 알림은 owner + 일행에게만 · 주민마다 동시 5개 · owner 가 섬을 나가면 끝 */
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

        List<Map<String, Object>> of(PlayerPrincipal p) {
            return told.getOrDefault(p.playerId(), List.of());
        }
    }

    @Test
    @DisplayName("동행 알림 · 동행 중 말풍선은 owner + 일행에게만 · 옆에 없던 사람은 안 받음 · 일행 말은 공용 주민을 안 멈춤")
    void notifiesOnlyOwnerAndParty() {
        Stage stage = new Stage();
        NpcChatService s = service(new FakeLlm(m -> reply("happy", "none", "", "응, 가자.")), true, 100, stage);
        PlayerPrincipal a = player("에이"), b = player("비"), c = player("씨");
        stage.near.put(a.playerId(), Set.of(b.playerId())); // B 는 A 옆에서 같이 걷던 사람

        NpcChatService.ActReply walk = s.act(a, "rangi", press("go_walk", "namsan"));
        assertThat(walk.ok()).isTrue();
        assertThat(stage.of(a)).hasSize(1);
        assertThat(stage.of(b)).hasSize(1);
        assertThat(stage.of(c)).as("다른 사람 화면의 주민은 하던 일을 계속").isEmpty();
        assertThat(stage.announced).isEmpty();
        assertThat(stage.of(b).getFirst()).containsEntry("act", "go_to").containsEntry("place", "namsan").containsEntry("companion", "start")
                .containsEntry("seq", walk.seq()).containsEntry("from", "r-" + a.playerId().toString().substring(0, 4));
        assertThat(s.companionOf("rangi", b.playerId()).owner()).isEqualTo(a.playerId());

        // 동행 중 owner 의 말은 분신 말풍선 → owner + 일행에게만, 섬 전체엔 안 감
        s.chat(a, "rangi", say("남산 좋다"));
        assertThat(stage.announced).isEmpty();
        assertThat(stage.of(b).getLast()).containsKey("say");
        assertThat(stage.of(c)).isEmpty();
        // 일행 B 의 말도 공용 주민을 멈추지 않음 (B 화면의 주민은 분신)
        assertThat(s.hold(b, "rangi").held()).isFalse();
        assertThat(s.hold(c, "rangi").held()).as("C 가 말 걸면 공용 주민은 멈춤").isTrue();
        // C 의 말은 섬 전체 말풍선 (공용 주민)
        s.chat(c, "rangi", say("안녕"));
        assertThat(stage.announced).hasSize(1);

        // 일행은 따로 같이 가기를 못 누름 (이미 같이 다니는 중) · [헤어지자] 버튼은 owner 에게만
        NpcChatService.ActReply again = s.act(b, "rangi", press("go_walk", "gyeongbok"));
        assertThat(again.ok()).isFalse();
        assertThat(again.speech()).isIn(lines("rangi", "refuse.together"));
        assertThat(again.buttons()).isEmpty();

        // [그래, 가 봐] → owner + 일행 화면의 분신이 button.leave 하고 돌아감 · 둘 다 친밀도 +5
        NpcChatService.ActReply back = s.act(a, "rangi", press("go_back", null));
        assertThat(back.ok()).isTrue();
        Map<String, Object> end = stage.of(b).getLast();
        assertThat(end).containsEntry("companion", "end").containsEntry("act", "go_home").containsEntry("seq", back.seq());
        assertThat((String) end.get("say")).isIn(lines("rangi", "button.leave"));
        assertThat(stage.of(a).getLast()).containsEntry("companion", "end");
        assertThat(stage.of(c)).isEmpty();
        assertThat(s.bonds().load(b.playerId(), "rangi").score()).isEqualTo(5);
        assertThat(s.companionOf("rangi", b.playerId())).isNull();
    }

    @Test
    @DisplayName("세션 중에 owner 차에 탄 사람도 일행이 되어 분신을 봄 (중간 합류 join) · 걸어서 옆에 온 사람은 안 넣음")
    void carMateJoinsMidway() {
        Stage stage = new Stage();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage);
        PlayerPrincipal a = player("에이"), b = player("비"), c = player("씨");
        NpcChatService.ActReply ride = s.act(a, "rangi", press("go_ride", "myeongdong"));
        assertThat(ride.ok()).isTrue();
        assertThat(stage.of(b)).isEmpty();

        stage.near.put(a.playerId(), Set.of(c.playerId()));
        stage.car.put(a.playerId(), Set.of(b.playerId()));
        s.companionTick();
        s.companionTick(); // 한 번만
        assertThat(stage.of(b)).hasSize(1);
        assertThat(stage.of(b).getFirst()).containsEntry("act", "ride").containsEntry("join", true)
                .containsEntry("follow", ride.followId());
        assertThat((long) stage.of(b).getFirst().get("seq")).isGreaterThan(ride.seq());
        assertThat(stage.of(c)).isEmpty();
    }

    @Test
    @DisplayName("한 주민과 동시에 5세션까지 · 여섯째는 refuse.busy (김싸피 · 몽실 사장) · 하나 끝나면 다시 됨")
    void capRefusesBusy() {
        for (String code : List.of("rangi", "mongsil")) {
            Stage stage = new Stage();
            NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage);
            List<PlayerPrincipal> owners = new ArrayList<>();
            for (int i = 0; i < NpcCompanions.CAP; i++) {
                PlayerPrincipal p = player("주민" + i);
                owners.add(p);
                assertThat(s.act(p, code, press("go_ride", "gyeongbok")).ok()).as(code + " " + i).isTrue();
            }
            PlayerPrincipal late = player("늦은이");
            NpcChatService.ActReply busy = s.act(late, code, press("go_ride", "gyeongbok"));
            assertThat(busy.ok()).as(code).isFalse();
            assertThat(busy.walk()).isEqualTo("none");
            assertThat(busy.speech()).as(code).isIn(lines(code, "refuse.busy"));
            assertThat(stage.of(late)).isEmpty();
            String other = "rangi".equals(code) ? "mongsil" : "rangi";
            assertThat(s.act(late, other, press("go_ride", "gyeongbok")).ok()).as("다른 주민은 따로 셈").isTrue();

            s.act(owners.getFirst(), code, press("go_back", null));
            assertThat(s.act(late, code, press("go_ride", "gyeongbok")).ok()).as(code + " 하나 끝난 뒤").isTrue();
        }
    }

    @Test
    @DisplayName("owner 가 섬을 나가면 세션이 끝나고 일행 화면의 분신이 돌아감 (친밀도 없음) · 시간이 다 되면 끝 (+5)")
    void ownerLeavesEndsSession() {
        Stage stage = new Stage();
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(new FakeLlm(m -> "{}"), true, 100, stage, memory);
        PlayerPrincipal a = shyless(s, "rangi"), b = player("비");
        stage.near.put(a.playerId(), Set.of(b.playerId()));
        assertThat(s.act(a, "rangi", press("follow", null)).ok()).isTrue();
        assertThat(s.companionOf("rangi", b.playerId())).isNotNull();

        stage.away.add(a.playerId());
        s.memberLeft(a.playerId());
        assertThat(s.companionOf("rangi", a.playerId())).isNull();
        assertThat(s.companionOf("rangi", b.playerId())).isNull();
        Map<String, Object> end = stage.of(b).getLast();
        assertThat(end).containsEntry("companion", "end").containsEntry("why", "left").containsEntry("from", null);
        assertThat((String) end.get("say")).isIn(lines("rangi", "button.leave"));
        assertThat(s.bonds().load(a.playerId(), "rangi").score()).isZero();
        int seen = stage.of(b).size();
        s.memberLeft(a.playerId());
        s.sweep();
        assertThat(stage.of(b)).as("한 번만 끝냄").hasSize(seen);

        // 섬 떠남 알림을 놓쳐도 sweep 이 정리
        stage.away.clear();
        assertThat(s.act(a, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        stage.away.add(a.playerId());
        s.sweep();
        assertThat(s.companionOf("rangi", a.playerId())).isNull();

        // 시간이 다 됨 → 끝 알림 + 친밀도 +5 (실제 5분 = 섬 7시간쯤 뒤라 마지막에)
        stage.away.clear();
        assertThat(s.act(a, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        memory.now = memory.now.plus(NpcChatService.WALK_FOR).plusSeconds(1);
        s.sweep();
        assertThat(stage.of(a).getLast()).containsEntry("companion", "end").containsEntry("why", "timeout");
        assertThat(s.bonds().load(a.playerId(), "rangi").score()).isEqualTo(5);
    }
}
