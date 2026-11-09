package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 에이전트 카드 관리 (2026-11-09): 이름만 빠르게 보는 목록 · 카드 원본 보기 · 수정 · 삭제 · 여러 장 한꺼번에 만들기.
 *
 * <p>이름 목록은 질의 한 번 (agent_cards + 가입한 플레이어). 무거운 운영 표({@link AgentBoardPage})는 거치지 않는다.
 * 수정은 로그인 id 를 그대로 두고 카드만 바꾼다 (검사는 만들 때와 같은 {@link AgentCardRules}). 닉네임이 바뀌면 게임 속 이름도 바꾼다.
 * 삭제는 카드를 지우고 이미 가입한 계정은 DELETED 로 막는다 — 기록(거래 · 채팅)은 남고, 실행기는 15초 안에 그 에이전트를 내보낸다.
 */
@Service
public class AgentCardAdmin {

    static final int IMPORT_MAX = 50;

    private final JdbcClient db;
    private final JsonMapper json;
    private final AgentAccounts accounts;

    public AgentCardAdmin(JdbcClient db, JsonMapper json, AgentAccounts accounts) {
        this.db = db;
        this.json = json;
        this.accounts = accounts;
    }

    /** 이름 목록: loginId · 닉네임 · 켜짐 · playerId(아직 입장 전이면 null) */
    public List<Map<String, Object>> names() {
        return db.sql("""
                SELECT c.login_id, c.nickname, c.enabled, p.id AS player_id
                  FROM agent_cards c
                  LEFT JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
                  LEFT JOIN players p ON p.account_id=ai.account_id
                 ORDER BY c.nickname
                """).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("loginId", rs.getString("login_id"));
            m.put("nickname", rs.getString("nickname"));
            m.put("enabled", rs.getBoolean("enabled"));
            m.put("playerId", rs.getObject("player_id", UUID.class));
            return m;
        }).list();
    }

    /** 카드 하나 (원본 JSON 포함) */
    public Map<String, Object> card(String loginId) {
        Map<String, Object> row = names().stream().filter(m -> m.get("loginId").equals(loginId)).findFirst()
                .orElseThrow(() -> new ApiProblem(404, "AGENT_NOT_FOUND", "없는 에이전트입니다."));
        String raw = db.sql("SELECT card::text FROM agent_cards WHERE login_id=?").param(loginId).query(String.class).single();
        Map<String, Object> out = new LinkedHashMap<>(row);
        out.put("card", json.readValue(raw, Map.class));
        return out;
    }

    /** 카드 수정: 검사 → 로그인 id 유지 → 닉네임이 바뀌면 플레이어 이름도 */
    @Transactional
    public Map<String, Object> update(String loginId, Map<String, Object> input) {
        Map<String, Object> before = card(loginId);
        Map<String, Object> card = AgentCardRules.normalize(input);
        String nickname = String.valueOf(card.get("nickname"));
        boolean renamed = !nickname.equals(before.get("nickname"));
        if (renamed) accounts.requireAllowedNickname(nickname, String.valueOf(before.get("nickname")));
        Map<String, Object> full = new LinkedHashMap<>();
        full.put("loginId", loginId);
        full.putAll(card);
        try {
            db.sql("UPDATE agent_cards SET nickname=?, card=CAST(? AS jsonb), updated_at=now() WHERE login_id=?")
                    .params(nickname, json.writeValueAsString(full), loginId).update();
            if (renamed && before.get("playerId") != null)
                db.sql("UPDATE players SET nickname=? WHERE id=?").params(nickname, before.get("playerId")).update();
        } catch (DataIntegrityViolationException e) {
            throw new ApiProblem(409, "ALREADY_EXISTS", "이미 쓰고 있는 닉네임입니다.");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("loginId", loginId);
        out.put("nickname", nickname);
        out.put("renamed", renamed);
        out.put("card", full);
        return out;
    }

    /** 삭제: 카드 지움 + 가입한 계정은 DELETED (로그인 막힘). 기록은 남긴다 */
    @Transactional
    public Map<String, Object> delete(String loginId) {
        Map<String, Object> before = card(loginId);
        db.sql("DELETE FROM agent_cards WHERE login_id=?").param(loginId).update();
        int accountsClosed = db.sql("""
                UPDATE accounts a SET status='DELETED', updated_at=now()
                  FROM auth_identities ai
                 WHERE ai.account_id=a.id AND ai.provider='LOCAL' AND ai.provider_subject=?
                """).param(loginId).update();
        if (before.get("playerId") instanceof UUID id) accounts.forget(id);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("loginId", loginId);
        out.put("nickname", before.get("nickname"));
        out.put("accountClosed", accountsClosed > 0);
        return out;
    }

    /** 여러 장 만들기 (JSON · SQL 붙여넣기): 한 장씩 따로 검사 — 틀린 카드만 빠지고 나머지는 만들어진다 */
    public Map<String, Object> importCards(List<Map<String, Object>> cards) {
        if (cards == null || cards.isEmpty() || cards.size() > IMPORT_MAX)
            throw new ApiProblem(400, "INVALID_CARDS", "카드는 1~" + IMPORT_MAX + "장입니다.");
        List<Map<String, Object>> results = new ArrayList<>();
        int created = 0;
        for (int i = 0; i < cards.size(); i++) {
            Map<String, Object> in = cards.get(i);
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("index", i);
            r.put("nickname", in == null ? null : in.get("nickname"));
            try {
                Map<String, Object> made = accounts.createFullCard(in);
                r.put("ok", true);
                r.put("loginId", made.get("loginId"));
                created++;
            } catch (ApiProblem e) {
                r.put("ok", false);
                r.put("error", e.getMessage());
            }
            results.add(r);
        }
        return Map.of("created", created, "failed", cards.size() - created, "results", results);
    }
}
