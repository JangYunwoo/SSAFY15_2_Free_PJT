package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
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
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 수 채우기 (2026-11-07).
 *
 * <p>관리자가 정한 에이전트 수(agent_workforce.population_target, 기본 50)보다 적으면 10분마다 최대 10명씩 만든다.
 * 카드는 규칙 생성기(성향 · 목표 종류 · 성격 · 말투 · 경제 성향 무작위)로, 닉네임은 실제 유저 닉네임에서 배운 한글 이름
 * ({@link AgentNicknameModel}). 모두 한국어권. 서버 카드 검사 · 생성기 검사(겹침 · 다양성)를 통과한 것만 저장하고,
 * 실행기가 15초 안에 카드를 읽어 가입 · 입장한다. 동시에 섬에 있는 수는 교대 출근({@link AgentRoster})이 맞춘다.
 *
 * <p>오류는 조용히 버리지 않는다 (2026-11-07 관측성). 닉네임이 막 겹친 경우만 새 초안으로 {@link #NICKNAME_RETRIES}번 다시 하고,
 * 나머지(DB · 카드 검사 · 서버 오류)는 정해진 오류 코드로 로그와 {@code agent_population_runs} 에 남긴다. 로그와 기록에는
 * 비밀번호 · 개인정보 · 예외 원문(SQL 값이 들어갈 수 있음)을 넣지 않고 코드 · 예외 종류 · 서버가 만든 짧은 설명만 쓴다.
 */
@Service
public class AgentAutoPopulation {

    private static final Logger log = LoggerFactory.getLogger(AgentAutoPopulation.class);
    static final int MAX_PER_RUN = 10;
    static final int NICKNAME_RETRIES = 3;
    static final int KEEP_DAYS = 14;

    /** 실패 분류: 화면 · 로그에 보이는 코드와 설명 */
    public enum Failure {
        NICKNAME_RETRY_EXHAUSTED("닉네임이 계속 겹쳐서 다시 시도 횟수를 다 씀"),
        DRAFT_EXHAUSTED("검사를 통과하는 카드 초안을 만들지 못함"),
        VALIDATION("카드 검사에서 거절됨"),
        DB_ERROR("DB 저장 · 조회 오류"),
        SERVER_ERROR("서버 내부 오류");

        final String label;

        Failure(String label) {
            this.label = label;
        }
    }

    /** 한 명을 만들다 생긴 실패 (code · 사람이 읽을 이유). 이유는 서버가 만든 글만 담는다 */
    record FailureInfo(Failure code, String reason) {
    }

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentGenerator generator;
    private final ObjectProvider<Island> island;

    private final boolean enabled;

    public AgentAutoPopulation(JdbcClient db, AgentAccounts accounts, AgentGenerator generator, ObjectProvider<Island> island,
            @org.springframework.beans.factory.annotation.Value("${app.agents.auto-population.enabled:true}") boolean enabled) {
        this.enabled = enabled;
        this.db = db;
        this.accounts = accounts;
        this.generator = generator;
        this.island = island;
    }

    @Scheduled(initialDelay = 300_000, fixedDelay = 600_000)
    public void tick() {
        if (!enabled) return;
        try {
            Map<String, Object> r = fill(MAX_PER_RUN, new Random(), "schedule");
            if (((Number) r.get("created")).intValue() > 0 || ((Number) r.get("failed")).intValue() > 0)
                log.info("event=agent_population_fill target={} before={} created={} failed={} retried={}", r.get("target"), r.get("before"),
                        r.get("created"), r.get("failed"), r.get("retried"));
        } catch (RuntimeException e) {
            FailureInfo f = classify(e);
            log.warn("event=agent_population_fill_failed code={} exception={}", f.code(), e.getClass().getSimpleName());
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
                 WHERE a.account_type = 'REAL_USER' AND p.nickname IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM auth_identities ai JOIN agent_cards c ON c.login_id=ai.provider_subject
                                    WHERE ai.account_id=p.account_id AND ai.provider='LOCAL')
                """).query((rs, i) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2))).list().stream()
                .filter(e -> !agents.contains(e.getKey())).map(Map.Entry::getValue).toList();
    }

    public Map<String, Object> fill(int limit, Random rng) {
        return fill(limit, rng, "admin");
    }

    /** 모자란 만큼(최대 limit) 만든다. 돌려주는 값: 목표 · 지금 · 만든 수 · 실패 수 · 다시 시도 수 · 마지막 실패 · 이름 출처 */
    public synchronized Map<String, Object> fill(int limit, Random rng, String trigger) {
        int target = target();
        long now = current();
        int need = (int) Math.max(0, Math.min(limit, target - now));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("target", target);
        out.put("before", now);
        List<String> created = new ArrayList<>();
        int failed = 0;
        int retried = 0;
        FailureInfo last = null;
        Map<String, Integer> failures = new LinkedHashMap<>();
        if (need > 0) {
            AgentNicknameModel model = AgentNicknameModel.train(humanNicknames());
            Set<String> takenKeys = new HashSet<>();
            db.sql("SELECT nickname FROM players WHERE nickname IS NOT NULL UNION SELECT nickname FROM agent_cards").query(String.class).list()
                    .forEach(n -> AgentNicknameModel.markTaken(takenKeys, n));
            List<Map<String, Object>> existing = generator.existingCards();
            Set<String> takenNames = generator.takenNicknames();
            for (int i = 0; i < need; i++) {
                FailureInfo failure = null;
                for (int attempt = 0; attempt <= NICKNAME_RETRIES; attempt++) {
                    Map<String, Object> card;
                    try {
                        card = draft(rng, model, takenKeys, existing, takenNames);
                    } catch (RuntimeException e) {
                        failure = classify(e);
                        logFailure(failure, e, attempt);
                        break;
                    }
                    if (card == null) {
                        failure = new FailureInfo(Failure.DRAFT_EXHAUSTED, Failure.DRAFT_EXHAUSTED.label);
                        logFailure(failure, null, attempt);
                        break;
                    }
                    try {
                        Map<String, Object> saved = accounts.createFullCard(card);
                        String nick = String.valueOf(saved.get("nickname"));
                        created.add(nick);
                        AgentNicknameModel.markTaken(takenKeys, nick);
                        takenNames.add(AgentGenerator.normalizeName(nick));
                        existing.add(card);
                        failure = null;
                        break;
                    } catch (RuntimeException e) {
                        if (isNicknameClash(e)) {
                            // 같은 이름이 막 생겼으면 표시해 두고 새 초안으로 다시 (제한 횟수까지)
                            AgentNicknameModel.markTaken(takenKeys, String.valueOf(card.get("nickname")));
                            takenNames.add(AgentGenerator.normalizeName(String.valueOf(card.get("nickname"))));
                            failure = new FailureInfo(Failure.NICKNAME_RETRY_EXHAUSTED, Failure.NICKNAME_RETRY_EXHAUSTED.label);
                            if (attempt < NICKNAME_RETRIES) {
                                retried++;
                                continue;
                            }
                            logFailure(failure, e, attempt);
                            break;
                        }
                        failure = classify(e);
                        logFailure(failure, e, attempt);
                        break;
                    }
                }
                if (failure != null) {
                    failed++;
                    last = failure;
                    failures.merge(failure.code().name(), 1, Integer::sum);
                }
            }
            out.put("nameSource", model == null ? "rule" : "learned");
        }
        out.put("created", created.size());
        out.put("failed", failed);
        out.put("retried", retried);
        out.put("failures", failures);
        out.put("lastFailure", last == null ? null : Map.of("code", last.code().name(), "reason", last.reason()));
        out.put("nicknames", created);
        if (need > 0) record(trigger, target, now, need, created.size(), failed, retried, last);
        return out;
    }

    /** 닉네임이 겹쳐서 난 실패: 서버 닉네임 검사(같은 · 비슷한 이름) 또는 DB 고유 키 */
    static boolean isNicknameClash(RuntimeException e) {
        if (e instanceof ApiProblem p) return "ALREADY_EXISTS".equals(p.code()) || "SIMILAR_NICKNAME".equals(p.code());
        return e instanceof DataIntegrityViolationException;
    }

    /** 예외 → 오류 코드와 서버가 만든 이유. 예외 원문은 SQL 값 · 입력이 섞일 수 있어 쓰지 않는다 (ApiProblem 은 서버 문구라 그대로) */
    static FailureInfo classify(RuntimeException e) {
        if (e instanceof ApiProblem p) {
            String msg = p.getMessage() == null ? "" : p.getMessage();
            return new FailureInfo(Failure.VALIDATION, truncate(Failure.VALIDATION.label + " (" + p.code() + "): " + msg, 200));
        }
        if (e instanceof DataAccessException) return new FailureInfo(Failure.DB_ERROR, Failure.DB_ERROR.label + " (" + e.getClass().getSimpleName() + ")");
        return new FailureInfo(Failure.SERVER_ERROR, Failure.SERVER_ERROR.label + " (" + e.getClass().getSimpleName() + ")");
    }

    private static void logFailure(FailureInfo f, RuntimeException e, int attempt) {
        // 코드 · 예외 종류 · 시도 번호만. 닉네임 · 로그인 id · 비밀번호 · 예외 메시지는 남기지 않는다
        log.warn("event=agent_population_create_failed code={} attempt={} exception={}", f.code(), attempt,
                e == null ? "none" : e.getClass().getSimpleName());
    }

    private static String truncate(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max);
    }

    private void record(String trigger, int target, long before, int need, int created, int failed, int retried, FailureInfo last) {
        try {
            db.sql("""
                    INSERT INTO agent_population_runs(trigger,target,before_count,needed,created,failed,retried,last_failure_code,last_failure_reason)
                    VALUES (?,?,?,?,?,?,?,?,?)
                    """).params(trigger, target, (int) before, need, created, failed, retried,
                    last == null ? null : last.code().name(), last == null ? null : last.reason()).update();
            db.sql("DELETE FROM agent_population_runs WHERE at < now() - make_interval(days => ?)").param(KEEP_DAYS).update();
        } catch (DataAccessException e) {
            log.warn("event=agent_population_record_failed code={} exception={}", Failure.DB_ERROR, e.getClass().getSimpleName());
        }
    }

    /**
     * 관리자 화면 상태: 목표 · 지금 카드 수 · 지금 섬에 있는 에이전트 수 · 최근 24시간 만든 수/실패 수 · 마지막 실행 · 마지막 실패 이유.
     */
    public Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("target", target());
        out.put("cards", current());
        out.put("allCards", db.sql("SELECT count(*) FROM agent_cards").query(Long.class).single());
        out.put("online", onlineAgents());
        Map<String, Object> recent = new LinkedHashMap<>();
        db.sql("""
                SELECT count(*) AS runs, coalesce(sum(created),0) AS created, coalesce(sum(failed),0) AS failed, coalesce(sum(retried),0) AS retried
                FROM agent_population_runs WHERE at >= now() - interval '24 hours'
                """).query((rs, i) -> {
            recent.put("windowHours", 24);
            recent.put("runs", rs.getLong("runs"));
            recent.put("created", rs.getLong("created"));
            recent.put("failed", rs.getLong("failed"));
            recent.put("retried", rs.getLong("retried"));
            return 1;
        }).list();
        out.put("recent", recent);
        out.put("lastRun", db.sql("SELECT at, trigger, created, failed FROM agent_population_runs ORDER BY at DESC, id DESC LIMIT 1")
                .query((rs, i) -> runRow(rs.getTimestamp("at"), Map.of("trigger", rs.getString("trigger"), "created", rs.getInt("created"),
                        "failed", rs.getInt("failed")))).optional().orElse(null));
        out.put("lastFailure", db.sql("""
                SELECT at, last_failure_code, last_failure_reason FROM agent_population_runs
                WHERE last_failure_code IS NOT NULL ORDER BY at DESC, id DESC LIMIT 1
                """).query((rs, i) -> runRow(rs.getTimestamp("at"), Map.of("code", rs.getString("last_failure_code"),
                "reason", String.valueOf(rs.getString("last_failure_reason"))))).optional().orElse(null));
        return out;
    }

    private static Map<String, Object> runRow(Timestamp at, Map<String, Object> rest) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("at", at.toInstant().toString());
        m.putAll(rest);
        return m;
    }

    /** 지금 섬에 들어와 있는 에이전트 수 (같은 에이전트의 여러 연결은 한 명) */
    private long onlineAgents() {
        Island live = island.getIfAvailable();
        if (live == null) return 0;
        Set<UUID> members = new HashSet<>();
        for (Map<String, Object> r : live.liveList()) if (r.get("playerId") instanceof UUID id) members.add(id);
        return accounts.agentIdsAmong(members).size();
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
