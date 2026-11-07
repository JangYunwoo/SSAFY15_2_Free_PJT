package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * 에이전트 수 채우기 (2026-11-07).
 *
 * <p>관리자가 정한 에이전트 수(agent_workforce.population_target, 기본 50)보다 적으면 10분마다 최대 10명씩 만든다.
 * 카드는 규칙 생성기(성향 · 목표 종류 · 성격 · 말투 · 경제 성향 무작위)로, 닉네임은 실제 유저 닉네임에서 배운 한글 이름
 * ({@link AgentNicknameModel}). 모두 한국어권. 서버 카드 검사 · 생성기 검사(겹침 · 다양성)를 통과한 것만 저장하고,
 * 실행기가 15초 안에 카드를 읽어 가입 · 입장한다. 동시에 섬에 있는 수는 교대 출근({@link AgentRoster})이 맞춘다.
 */
@Service
public class AgentAutoPopulation {

    private static final Logger log = LoggerFactory.getLogger(AgentAutoPopulation.class);
    static final int MAX_PER_RUN = 10;

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentGenerator generator;

    private final boolean enabled;

    public AgentAutoPopulation(JdbcClient db, AgentAccounts accounts, AgentGenerator generator,
            @org.springframework.beans.factory.annotation.Value("${app.agents.auto-population.enabled:true}") boolean enabled) {
        this.enabled = enabled;
        this.db = db;
        this.accounts = accounts;
        this.generator = generator;
    }

    @Scheduled(initialDelay = 300_000, fixedDelay = 600_000)
    public void tick() {
        if (!enabled) return;
        try {
            Map<String, Object> r = fill(MAX_PER_RUN, new Random());
            if (((Number) r.get("created")).intValue() > 0) log.info("event=agent_population_fill {}", r);
        } catch (RuntimeException e) {
            log.warn("event=agent_population_fill_failed message={}", e.getMessage());
        }
    }

    public int target() {
        return db.sql("SELECT population_target FROM agent_workforce WHERE id=1").query(Integer.class).optional().orElse(0);
    }

    long current() {
        return db.sql("SELECT count(*) FROM agent_cards WHERE enabled").query(Long.class).single();
    }

    /** 사람 닉네임 (에이전트 · 관리자 제외) */
    List<String> humanNicknames() {
        Set<UUID> agents = new HashSet<>();
        accounts.players().forEach(row -> agents.add((UUID) row.get("playerId")));
        return db.sql("""
                SELECT p.id, p.nickname FROM players p JOIN accounts a ON a.id=p.account_id
                 WHERE a.role <> 'ADMIN' AND p.nickname IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM auth_identities ai JOIN agent_cards c ON c.login_id=ai.provider_subject
                                    WHERE ai.account_id=p.account_id AND ai.provider='LOCAL')
                """).query((rs, i) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2))).list().stream()
                .filter(e -> !agents.contains(e.getKey())).map(Map.Entry::getValue).toList();
    }

    /** 모자란 만큼(최대 limit) 만든다. 돌려주는 값: 목표 · 지금 · 만든 수 · 이름 출처 */
    public synchronized Map<String, Object> fill(int limit, Random rng) {
        int target = target();
        long now = current();
        int need = (int) Math.max(0, Math.min(limit, target - now));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("target", target);
        out.put("before", now);
        List<String> created = new ArrayList<>();
        if (need > 0) {
            AgentNicknameModel model = AgentNicknameModel.train(humanNicknames());
            Set<String> takenKeys = new HashSet<>();
            db.sql("SELECT nickname FROM players WHERE nickname IS NOT NULL UNION SELECT nickname FROM agent_cards").query(String.class).list()
                    .forEach(n -> AgentNicknameModel.markTaken(takenKeys, n));
            List<Map<String, Object>> existing = generator.existingCards();
            Set<String> takenNames = generator.takenNicknames();
            for (int i = 0; i < need; i++) {
                Map<String, Object> card = draft(rng, model, takenKeys, existing, takenNames);
                if (card == null) continue;
                try {
                    Map<String, Object> saved = accounts.createFullCard(card);
                    String nick = String.valueOf(saved.get("nickname"));
                    created.add(nick);
                    AgentNicknameModel.markTaken(takenKeys, nick);
                    takenNames.add(AgentGenerator.normalizeName(nick));
                    existing.add(card);
                } catch (RuntimeException e) {
                    // 같은 이름이 막 생겼으면 다음 차례에 다시
                }
            }
            out.put("nameSource", model == null ? "rule" : "learned");
        }
        out.put("created", created.size());
        out.put("nicknames", created);
        return out;
    }

    private Map<String, Object> draft(Random rng, AgentNicknameModel model, Set<String> takenKeys, List<Map<String, Object>> existing,
            Set<String> takenNames) {
        for (int attempt = 0; attempt < 30; attempt++) {
            Map<String, Object> card = new LinkedHashMap<>(generator.ruleDraft(rng));
            String nick = model == null ? null : model.generate(rng, takenKeys);
            if (nick == null) nick = AgentIdentity.nickname(rng.nextBoolean() ? "korean_name" : "korean_game", "ko-KR", rng);
            if (takenKeys.contains(AgentIdentity.key(nick))) continue;
            if (AgentNicknames.bannedWord(nick) != null) continue;
            card.put("nickname", nick);
            // 한글 닉네임 · 한국어권 (사용자 요청: 한글 닉네임 50명)
            card.put("locale", "ko-KR");
            card.put("primaryLanguage", "ko");
            card.put("chatLanguages", List.of("ko"));
            card.put("koreanLevel", "fluent");
            card.put("timezone", "Asia/Seoul");
            card.remove("nicknameStyle");
            if (generator.check(card, existing, takenNames).isEmpty()) return card;
        }
        return null;
    }
}
