package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 숫자 꼬리 닉네임 정리 (작업지시 5번): 에이전트 닉네임 끝의 숫자를 정리한다. 내부 id · 로그인 id · 참조 키는 그대로.
 *
 * <p>재명명 규칙 (사전 검증 → 적용):
 * <ol>
 *   <li>끝 숫자를 뗀 이름이 닉네임 규칙(글자 · 금칙어 · 같은 이름 · 숫자만 다른 이름 · 한 글자 차이)을 통과하면 그 이름 ({@code strip})</li>
 *   <li>아니면 새 이름 후보(숫자 없는 생성기)에서 규칙을 통과하는 첫 이름 ({@code new}) — 숫자 접미사로 충돌을 풀지 않는다</li>
 *   <li>그것도 못 찾으면 바꾸지 않고 {@code skip} (관리자가 직접)</li>
 * </ol>
 * 같은 정리 안에서 정한 새 이름끼리도 겹치지 않게 차례로 "이미 있는 이름" 에 더한다.
 * 적용은 미리보기와 같은 계산을 잠금 안에서 다시 한다 (그사이 생긴 이름과 겹치지 않게).
 */
@Service
public class AgentNicknameCleanup {

    private final JdbcClient db;
    private final AgentNicknames nicknames;

    public AgentNicknameCleanup(JdbcClient db, AgentNicknames nicknames) {
        this.db = db;
        this.nicknames = nicknames;
    }

    record Agent(UUID playerId, String loginId, String nickname) {
    }

    List<Agent> digitTailed() {
        return db.sql("""
                SELECT p.id, c.login_id, p.nickname FROM agent_cards c
                JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
                JOIN players p ON p.account_id=ai.account_id
                WHERE p.nickname ~ '[0-9０-９]+$' ORDER BY p.nickname
                """).query((rs, i) -> new Agent(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list()
                .stream().filter(a -> AgentNicknames.digitTail(a.nickname()) || a.nickname().strip().matches("[0-9０-９]+")).toList();
    }

    /** 끝 숫자 떼기 (전각 숫자 · 사이 공백 · _ - 도 같이) */
    static String strip(String nickname) {
        return nickname == null ? "" : nickname.strip().replaceAll("[\\s_\\-]*[0-9０-９]+$", "").strip();
    }

    /** 정할 새 이름 목록 (적용하지 않음). seed 를 같게 주면 같은 결과 */
    List<Map<String, Object>> plan(List<Agent> agents, List<String> existingNames, long seed) {
        Random rng = new Random(seed);
        List<String> taken = new ArrayList<>(existingNames);
        Set<UUID> ids = new HashSet<>();
        agents.forEach(a -> ids.add(a.playerId()));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Agent a : agents) {
            List<String> others = new ArrayList<>(taken);
            others.remove(a.nickname()); // 자기 옛 이름과는 비교하지 않음
            String stripped = strip(a.nickname());
            String rule, next = null;
            if (AgentNicknames.rejection(stripped, others) == null) {
                rule = "strip";
                next = stripped;
            } else {
                List<String> c = AgentNicknames.candidates(1, rng, others);
                if (!c.isEmpty() && !AgentNicknames.digitTail(c.get(0))) {
                    rule = "new";
                    next = c.get(0);
                } else rule = "skip";
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("playerId", a.playerId());
            m.put("loginId", a.loginId());
            m.put("nickname", a.nickname());
            m.put("proposed", next);
            m.put("rule", rule);
            m.put("why", "strip".equals(rule) ? "끝 숫자만 뗌" : "new".equals(rule) ? "숫자를 떼면 다른 이름과 겹치거나 규칙에 걸려 새 이름" : "알맞은 새 이름을 못 찾음 (직접 정해 주세요)");
            out.add(m);
            if (next != null) {
                taken.remove(a.nickname());
                taken.add(next);
            }
        }
        return out;
    }

    public Map<String, Object> preview(long seed) {
        List<Map<String, Object>> items = plan(digitTailed(), nicknames.existing(), seed);
        return Map.of("items", items, "count", items.size(), "seed", seed);
    }

    /** 적용: 미리보기와 같은 seed 로 다시 계산해 players · agent_cards 닉네임만 바꾼다 (id · 로그인 id 그대로) */
    @Transactional
    public Map<String, Object> apply(long seed, Set<UUID> only) {
        db.sql("LOCK TABLE agent_cards IN SHARE ROW EXCLUSIVE MODE").update();
        List<Agent> targets = digitTailed().stream().filter(a -> only == null || only.isEmpty() || only.contains(a.playerId())).toList();
        List<Map<String, Object>> items = plan(targets, nicknames.existing(), seed);
        int renamed = 0;
        for (Map<String, Object> m : items) {
            String next = (String) m.get("proposed");
            if (next == null) continue;
            UUID id = (UUID) m.get("playerId");
            db.sql("UPDATE players SET nickname=? WHERE id=?").params(next, id).update();
            db.sql("""
                    UPDATE agent_cards SET nickname=?, card=jsonb_set(card, '{nickname}', to_jsonb(CAST(? AS text)), true) WHERE login_id=?
                    """).params(next, next, m.get("loginId")).update();
            renamed++;
        }
        return Map.of("items", items, "renamed", renamed);
    }
}
