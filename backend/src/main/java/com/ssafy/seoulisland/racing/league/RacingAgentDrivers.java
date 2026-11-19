package com.ssafy.seoulisland.racing.league;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.mvp.CustomizationService;

import tools.jackson.databind.JsonNode;

/**
 * 레이싱 "AI로 채우기" 에 나가는 에이전트 (쉬고 있는 에이전트 계정). 운전은 화면 AI 그대로, 에이전트는 이름 · 생김새 · 기록만 준다.
 *
 * <p>차례 표 {@code racing_agent_turns}:
 * <ul>
 *   <li>{@link #pick}: 쉬는 에이전트를 무작위로 골라 받아 간 회원에게 {@link #FETCH_LEASE} 동안 묶는다 (다른 판에 안 나감).
 *       같은 회원이 다시 받으면 판에 안 쓴 앞의 묶음은 풀린다.</li>
 *   <li>{@link #claim}: 판을 만들 때 그 회원에게 묶인 에이전트만 판에 넣을 수 있다 (남의 계정 · 사람 계정 위조 막기). 판 동안 {@link #RACE_LEASE}.</li>
 *   <li>{@link #release}: 판이 끝나면 풀고 쉬는 시간(cooldown)을 준다 → 다른 에이전트가 돌아가며 나간다.</li>
 * </ul>
 */
@Component
public class RacingAgentDrivers {
    /** 한 번에 받는 에이전트 상한 (F1 그리드 22대 - 나) */
    public static final int MAX_COUNT = 21;
    static final Duration FETCH_LEASE = Duration.ofMinutes(10);
    static final Duration RACE_LEASE = Duration.ofHours(3);

    public record AgentDriver(UUID id, String name, JsonNode look) {
    }

    private final JdbcClient db;
    private final AgentAccounts agents;
    private final CustomizationService customization;
    private final Duration raceCooldown;

    public RacingAgentDrivers(JdbcClient db, AgentAccounts agents, CustomizationService customization,
            @Value("${app.agents.racing.race-cooldown:PT2M}") Duration raceCooldown) {
        this.db = db;
        this.agents = agents;
        this.customization = customization;
        this.raceCooldown = raceCooldown;
    }

    public Duration raceCooldown() {
        return raceCooldown;
    }

    /** 쉬는 에이전트 최대 count 명을 holder 에게 묶어 돌려준다. 모자라면 있는 만큼 (0명일 수 있음). */
    public List<AgentDriver> pick(UUID holder, int count) {
        int n = Math.max(0, Math.min(count, MAX_COUNT));
        Instant now = Instant.now();
        // 판에 안 쓴 앞 묶음은 푼다 (메뉴를 다시 열 때마다 에이전트가 쌓이지 않게)
        db.sql("UPDATE racing_agent_turns SET holder_id=NULL, leased_until=NULL, updated_at=now() WHERE holder_id=? AND leased_until <= ?")
                .params(holder, at(now.plus(FETCH_LEASE).plusSeconds(1))).update();
        if (n == 0) return List.of();
        List<AgentDriver> out = new ArrayList<>();
        for (Map.Entry<UUID, String> a : idle(now, n * 2 + 4)) {
            if (out.size() >= n) break;
            if (a.getKey().equals(holder) || !lease(a.getKey(), holder, now, FETCH_LEASE)) continue;
            out.add(new AgentDriver(a.getKey(), a.getValue(), lookOf(a.getKey())));
        }
        return out;
    }

    /** 서버가 판에 바로 앉힐 때 (레이싱 센터 혼자 하기 · 방): 쉬는 에이전트 최대 count 명을 ttl 동안 holder 에게 묶는다. */
    public List<AgentDriver> assign(UUID holder, int count, Duration ttl) {
        int n = Math.max(0, Math.min(count, MAX_COUNT));
        if (n == 0) return List.of();
        Instant now = Instant.now();
        List<AgentDriver> out = new ArrayList<>();
        for (Map.Entry<UUID, String> a : idle(now, n * 2 + 4)) {
            if (out.size() >= n) break;
            if (a.getKey().equals(holder) || !lease(a.getKey(), holder, now, ttl)) continue;
            out.add(new AgentDriver(a.getKey(), a.getValue(), lookOf(a.getKey())));
        }
        return out;
    }

    /** Put the player's current companion in the room first when it is free, then use ordinary idle drivers. */
    public List<AgentDriver> assignPreferred(UUID holder, UUID preferred, int count, Duration ttl) {
        int n = Math.max(0, Math.min(count, MAX_COUNT));
        if (n == 0) return List.of();
        Instant now = Instant.now();
        List<AgentDriver> out = new ArrayList<>();
        if (preferred != null && !preferred.equals(holder) && agents.isAgent(preferred) && lease(preferred, holder, now, ttl)) {
            String name = agents.players().stream().filter(p -> preferred.equals(p.get("playerId"))).map(p -> String.valueOf(p.get("nickname"))).findFirst().orElse("동행 에이전트");
            out.add(new AgentDriver(preferred, name, lookOf(preferred)));
        }
        if (out.size() < n) for (Map.Entry<UUID, String> a : idle(now, n * 2 + 4)) {
            if (out.size() >= n) break;
            if (a.getKey().equals(holder) || a.getKey().equals(preferred) || !lease(a.getKey(), holder, now, ttl)) continue;
            out.add(new AgentDriver(a.getKey(), a.getValue(), lookOf(a.getKey())));
        }
        return out;
    }

    /** 레이싱 대기실 "AI 주민 부르기" 후보: 이름이 있는 에이전트 전부 → 이름 (다른 판에 묶였거나 쉬는 중이면 busy). */
    public record Roster(UUID id, String name, boolean busy) {
    }

    public List<Roster> roster(UUID holder) {
        Instant now = Instant.now();
        Set<UUID> busy = new LinkedHashSet<>(db.sql("""
                SELECT player_id FROM racing_agent_turns
                WHERE (holder_id IS DISTINCT FROM :holder AND leased_until IS NOT NULL AND leased_until > :now) OR (cooldown_until IS NOT NULL AND cooldown_until > :now)
                """).param("holder", holder).param("now", at(now)).query(UUID.class).list());
        List<Roster> out = new ArrayList<>();
        for (Map<String, Object> p : agents.players())
            if (p.get("nickname") instanceof String s && !s.isBlank() && p.get("playerId") instanceof UUID id)
                out.add(new Roster(id, s, busy.contains(id)));
        return out;
    }

    /** 방장이 고른 에이전트를 ttl 동안 holder 에게 묶는다 (이미 이 holder 에게 묶여 있어도 됨). 못 묶으면 null. */
    public AgentDriver assignChosen(UUID holder, UUID agent, String name, Duration ttl) {
        if (agent == null || agent.equals(holder) || !agents.isAgent(agent)) return null;
        Instant now = Instant.now();
        boolean held = db.sql("""
                INSERT INTO racing_agent_turns(player_id, holder_id, leased_until, updated_at) VALUES (:id, :holder, :until, now())
                ON CONFLICT (player_id) DO UPDATE SET holder_id=EXCLUDED.holder_id, leased_until=EXCLUDED.leased_until, updated_at=now()
                WHERE (racing_agent_turns.leased_until IS NULL OR racing_agent_turns.leased_until <= :now OR racing_agent_turns.holder_id = :holder)
                  AND (racing_agent_turns.cooldown_until IS NULL OR racing_agent_turns.cooldown_until <= :now)
                """).param("id", agent).param("holder", holder).param("until", at(now.plus(ttl))).param("now", at(now)).update() == 1;
        return held ? new AgentDriver(agent, name, lookOf(agent)) : null;
    }

    /** 이미 판에 넣은 에이전트 다시 보여 주기 (같은 판 재요청): 이름 · 생김새 */
    public AgentDriver driver(UUID id, String name) {
        return new AgentDriver(id, name, lookOf(id));
    }

    /** 지금 쉬는 에이전트 (은퇴 · 꺼진 카드 · 묶임 · 쉬는 시간 제외), 무작위 순서로 최대 limit 명. */
    public List<Map.Entry<UUID, String>> idle(Instant now, int limit) {
        List<Map.Entry<UUID, String>> all = new ArrayList<>();
        for (Map<String, Object> p : agents.players()) {
            Object nick = p.get("nickname");
            if (nick instanceof String s && !s.isBlank()) all.add(Map.entry((UUID) p.get("playerId"), s));
        }
        if (all.isEmpty()) return List.of();
        Set<UUID> busy = new LinkedHashSet<>(db.sql("""
                SELECT player_id FROM racing_agent_turns
                WHERE (leased_until IS NOT NULL AND leased_until > :now) OR (cooldown_until IS NOT NULL AND cooldown_until > :now)
                """).param("now", at(now)).query(UUID.class).list());
        all.removeIf(e -> busy.contains(e.getKey()));
        Collections.shuffle(all);
        return all.size() > limit ? all.subList(0, limit) : all;
    }

    /** 쉬는 중일 때만 묶는다 (동시에 두 판이 같은 에이전트를 잡지 않게, 조건부 upsert). */
    boolean lease(UUID agent, UUID holder, Instant now, Duration ttl) {
        return db.sql("""
                INSERT INTO racing_agent_turns(player_id, holder_id, leased_until, updated_at) VALUES (:id, :holder, :until, now())
                ON CONFLICT (player_id) DO UPDATE SET holder_id=EXCLUDED.holder_id, leased_until=EXCLUDED.leased_until, updated_at=now()
                WHERE (racing_agent_turns.leased_until IS NULL OR racing_agent_turns.leased_until <= :now)
                  AND (racing_agent_turns.cooldown_until IS NULL OR racing_agent_turns.cooldown_until <= :now)
                """).param("id", agent).param("holder", holder).param("until", at(now.plus(ttl))).param("now", at(now)).update() == 1;
    }

    /**
     * 판에 넣기: 모두 holder 에게 묶여 있고(받아 간 그 회원) 아직 에이전트여야 한다. 하나라도 아니면 false (판에 안 넣음).
     * 통과하면 판 동안 묶어 둔다.
     */
    public boolean claim(UUID holder, Collection<UUID> ids) {
        Set<UUID> set = new LinkedHashSet<>(ids);
        if (set.isEmpty()) return true;
        if (set.size() > MAX_COUNT) return false;
        for (UUID id : set) if (!agents.isAgent(id)) return false;
        Instant now = Instant.now();
        int held = db.sql("SELECT count(*) FROM racing_agent_turns WHERE player_id IN (:ids) AND holder_id=:holder AND leased_until > :now")
                .param("ids", List.copyOf(set)).param("holder", holder).param("now", at(now)).query(Integer.class).single();
        if (held != set.size()) return false;
        db.sql("UPDATE racing_agent_turns SET leased_until=:until, updated_at=now() WHERE player_id IN (:ids) AND holder_id=:holder")
                .param("until", at(now.plus(RACE_LEASE))).param("ids", List.copyOf(set)).param("holder", holder).update();
        return true;
    }

    /** 판이 끝남: 묶음을 풀고 cooldown 동안 쉬게 한다. */
    public void release(Collection<UUID> ids, Duration cooldown) {
        OffsetDateTime until = at(Instant.now().plus(cooldown));
        for (UUID id : new LinkedHashSet<>(ids))
            db.sql("""
                    INSERT INTO racing_agent_turns(player_id, holder_id, leased_until, cooldown_until, updated_at) VALUES (?, NULL, NULL, ?, now())
                    ON CONFLICT (player_id) DO UPDATE SET holder_id=NULL, leased_until=NULL, cooldown_until=EXCLUDED.cooldown_until, updated_at=now()
                    """).params(id, until).update();
    }

    JsonNode lookOf(UUID player) {
        try {
            return customization.lookOf(player);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static OffsetDateTime at(Instant t) {
        return t.atOffset(ZoneOffset.UTC);
    }
}
