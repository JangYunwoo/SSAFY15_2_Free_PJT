package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.agent.IdleAgentPicker;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.CustomizationService;

import tools.jackson.databind.json.JsonMapper;

/** AI로 채우기: 방장이 정한 수만큼 시작할 때 진짜 에이전트 계정을 앉힌다 · 섬 생김새 · 경기 끝나면 풀어 줌 · 결과 · 냥 */
class BattleAiFillTest {
    final JsonMapper mapper = new JsonMapper();
    final BattleStore store = mock(BattleStore.class);
    final BattleService service = new BattleService(store, mapper);
    final AgentAccounts accounts = mock(AgentAccounts.class);
    final CustomizationService looks = mock(CustomizationService.class);
    final List<UUID> agents = new ArrayList<>();

    BattleAiFillTest() {
        service.idleAgents(new IdleAgentPicker(accounts));
        service.looks(looks);
        when(looks.lookOf(any())).thenAnswer(i -> mapper.readTree("{\"hair\":\"" + i.getArgument(0) + "\"}"));
    }

    @AfterEach
    void close() {
        service.close();
    }

    void agents(int n) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            UUID id = UUID.randomUUID();
            agents.add(id);
            rows.add(Map.of("playerId", id, "nickname", "에이" + i, "coins", 0L));
        }
        when(accounts.players()).thenReturn(rows);
    }

    PlayerPrincipal human() {
        var p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "사람");
        when(store.bank(p.playerId())).thenReturn(mapper.readTree("{}"));
        return p;
    }

    BattleMatch room(PlayerPrincipal host, String gameMode) {
        BattleMatch r = service.room(UUID.fromString(mapper.valueToTree(service.create(host, null, "같이", "public", gameMode, "garden")).path("id").asText()));
        synchronized (r) {
            r.attach(host.playerId(), "s-host", System.currentTimeMillis());
            r.ready(host.playerId(), true);
        }
        return r;
    }

    @Test
    void 방장만_0에서_7까지_정하고_혼자여도_채우기가_있으면_시작할_수_있어_보인다() {
        PlayerPrincipal host = human(), peer = human();
        BattleMatch r = room(host, "team");
        service.join(peer, r.id, null);
        assertThatThrownBy(() -> r.setAiFill(peer.playerId(), 2)).hasMessageContaining("방장만");
        assertThatThrownBy(() -> r.setAiFill(host.playerId(), 8)).hasMessageContaining("0~7");
        service.leave(peer.playerId(), r.id);
        assertThat(mapper.valueToTree(r.lobbyDetails()).path("canStart").asBoolean()).isFalse();
        r.setAiFill(host.playerId(), 3);
        var lobby = mapper.valueToTree(r.lobbyDetails());
        assertThat(lobby.path("aiFill").asInt()).isEqualTo(3);
        assertThat(lobby.path("canStart").asBoolean()).as("1팀 방장 + 채울 AI 3").isTrue();
        assertThat(r.canStart()).as("실제 시작 검사는 앉은 사람만").isFalse();
    }

    @Test
    void 시작을_누르면_쉬는_에이전트가_섬_생김새로_앉고_다른_방에_있는_에이전트는_빠진다() throws Exception {
        agents(5);
        PlayerPrincipal host = human();
        // 한 명은 상주 방에 이미 앉아 있음
        service.seatResident(agents.get(0), "에이0");
        BattleMatch r = room(host, "team");
        r.setAiFill(host.playerId(), 7);
        long now = System.currentTimeMillis();
        service.fillAgents(r, host.playerId(), now);
        assertThat(r.agentSeats()).as("쉬는 에이전트 4명만 (모자라면 있는 만큼)").isEqualTo(4);
        assertThat(r.players).doesNotContainKey(agents.get(0));
        assertThat(r.host).isEqualTo(host.playerId());
        for (var p : r.players.values()) {
            if (!p.agent) continue;
            assertThat(p.fill && p.ready && p.connected()).isTrue();
            assertThat(p.look.path("hair").asText()).as("자기 섬 생김새").isEqualTo(p.id.toString());
            assertThat(service.membership.get(p.id)).isEqualTo(r.id);
        }
        var row = mapper.valueToTree(r.view(host.playerId(), now, true)).path("players").get(1);
        assertThat(row.path("look").path("hair").asText()).as("사람 look 과 같은 길로 화면에 간다").isEqualTo(row.path("id").asText());

        var started = service.start(r, now);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (!started.isDone() && System.nanoTime() < deadline) {
            service.tickAt(now);
            Thread.sleep(1);
        }
        started.get(1, TimeUnit.SECONDS);
        assertThat(r.phase).isEqualTo("loading");
        UUID seated = r.players.keySet().stream().filter(agents::contains).findFirst().orElseThrow();
        assertThatThrownBy(() -> service.seatResident(seated, "에이"))
            .as("채우기로 앉은 에이전트는 상주 방에 앉지 않는다").hasMessageContaining("다른 경기방");
    }

    @Test
    void 쉬는_에이전트가_없으면_아무도_앉지_않고_시작은_거절된다() {
        agents(0);
        PlayerPrincipal host = human();
        BattleMatch r = room(host, "solo");
        r.setAiFill(host.playerId(), 2);
        service.fillAgents(r, host.playerId(), System.currentTimeMillis());
        assertThat(r.agentSeats()).isZero();
        assertThatThrownBy(() -> service.start(r, System.currentTimeMillis())).hasMessageContaining("2명 이상");
    }

    @Test
    void 방장이_아니면_채우지_않고_수를_줄이면_앉은_채우기_에이전트가_나간다() {
        agents(3);
        PlayerPrincipal host = human(), peer = human();
        BattleMatch r = room(host, "solo");
        service.join(peer, r.id, null);
        r.setAiFill(host.playerId(), 3);
        service.fillAgents(r, peer.playerId(), System.currentTimeMillis());
        assertThat(r.agentSeats()).isZero();
        service.fillAgents(r, host.playerId(), System.currentTimeMillis());
        assertThat(r.agentSeats()).isEqualTo(3);
        List<UUID> out = r.setAiFill(host.playerId(), 1);
        assertThat(out).hasSize(2);
        assertThat(r.agentSeats()).isEqualTo(1);
    }

    @Test
    void 경기가_끝나면_채우기_에이전트를_풀어_주고_결과에는_사람처럼_경험치와_냥이_잡힌다() {
        agents(2);
        PlayerPrincipal host = human();
        BattleMatch r = room(host, "solo");
        r.setAiFill(host.playerId(), 2);
        long now = System.currentTimeMillis();
        service.fillAgents(r, host.playerId(), now);
        UUID agent = r.players.values().stream().filter(p -> p.agent).findFirst().orElseThrow().id;
        synchronized (r) {
            int placement = 1;
            for (var p : r.players.values()) {
                p.placement = placement++;
                p.survived = 120;
                p.kills = 1;
            }
            r.phase = "finished";
            r.endReason = "last_standing";
            r.finishedAt = now;
        }
        service.tickAt(now);
        assertThat(service.membership).doesNotContainKey(agent);
        assertThat(service.membership.get(host.playerId())).isEqualTo(r.id);

        BattleStore.Result result = BattleStore.resultOf(r);
        var row = result.rows().stream().filter(x -> x.playerId().equals(agent)).findFirst().orElseThrow();
        assertThat(BattleXp.award(r.id, row, result.rows().size()).xp()).isPositive();
        assertThat(BattleRewards.coins(row, result.rows().size())).isPositive();
    }

    @Test
    void 사람이_모두_나간_보통_대기실은_채우기_에이전트도_내보내고_닫힌다() {
        agents(2);
        PlayerPrincipal host = human();
        BattleMatch r = room(host, "solo");
        r.setAiFill(host.playerId(), 2);
        service.fillAgents(r, host.playerId(), System.currentTimeMillis());
        service.leave(host.playerId(), r.id);
        service.tickAt(System.currentTimeMillis());
        service.tickAt(System.currentTimeMillis());
        assertThat(service.rooms).doesNotContainKey(r.id);
        assertThat(service.membership).isEmpty();
    }

    @Test
    void 상주_에이전트도_섬_생김새로_앉는다() {
        agents(1);
        UUID roomId = (UUID) service.seatResident(agents.get(0), "에이0").get("roomId");
        assertThat(service.room(roomId).member(agents.get(0)).look.path("hair").asText()).isEqualTo(agents.get(0).toString());
    }
}
