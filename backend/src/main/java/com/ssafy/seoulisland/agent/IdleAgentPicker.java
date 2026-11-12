package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.function.Predicate;

import org.springframework.stereotype.Component;

/**
 * 게임 방을 채울 쉬는 에이전트 고르기 (게임마다 공용). 켜진 에이전트 계정 중 busy 가 아닌 사람을 섞어서 n명까지.
 * 바쁜지(이미 다른 방 · 교대 쉬는 중)는 부르는 게임이 정한다.
 */
@Component
public class IdleAgentPicker {
    public record Pick(UUID playerId, String nickname) {
    }

    private final AgentAccounts accounts;

    public IdleAgentPicker(AgentAccounts accounts) {
        this.accounts = accounts;
    }

    public List<Pick> pick(int n, Predicate<UUID> busy) {
        if (n <= 0) return List.of();
        List<Pick> out = new ArrayList<>();
        for (var row : accounts.players()) {
            UUID id = (UUID) row.get("playerId");
            if (id != null && !busy.test(id)) out.add(new Pick(id, String.valueOf(row.get("nickname"))));
        }
        Collections.shuffle(out);
        return out.size() > n ? List.copyOf(out.subList(0, n)) : out;
    }
}
