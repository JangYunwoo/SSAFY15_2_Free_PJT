package com.ssafy.seoulisland.fishing;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 낚시 · 도감 관리자 (7번 작업 9장). 모두 사유 필수 · admin_actions 감사 기록 · 바꾼 뒤 확률표를 통째로 다시 읽는다.
 *
 * <ul>
 *   <li>어종: 이름 · 등급 · 기준가(v2) · 가중치 · 공개/비공개 — 바꾼 표가 {@link FishingRules#validate()} 를 통과해야 저장</li>
 *   <li>등급 확률: 접근 방식마다 5등급 합 100 (±0.001) 이어야 저장</li>
 *   <li>기능 플래그: FISHING_V2 · FISH_COLLECTION · BOAT_FISHING</li>
 *   <li>테스트 계정 도감 강제 등록(보상 지급): 별도 테스트 계정 표식이 없어 <b>관리자 역할 계정</b>에만 허용</li>
 *   <li>도감 모두 켜기(보상 없음) · 도감 초기화: 운영자 QA 용으로 <b>아무 계정</b>에나 쓸 수 있다</li>
 * </ul>
 */
@Service
public class FishingAdminService {
    private static final Set<String> FLAGS = Set.of(FishingFlags.FISHING_V2, FishingFlags.FISH_COLLECTION, FishingFlags.BOAT_FISHING);

    private final JdbcClient db;
    private final FishingRuleStore rules;
    private final FishingFlags flags;
    private final FishCollectionService collection;
    private final AdminAuditLog audit;

    public FishingAdminService(JdbcClient db, FishingRuleStore rules, FishingFlags flags, FishCollectionService collection, AdminAuditLog audit) {
        this.db = db;
        this.rules = rules;
        this.flags = flags;
        this.collection = collection;
        this.audit = audit;
    }

    public record SpeciesUpdate(String name, String grade, Long price, Integer weight, Boolean visible, String reason) {}

    public record MixUpdate(String access, Map<String, Double> percents, String reason) {}

    public record FlagUpdate(Boolean enabled, String reason) {}

    @Transactional(readOnly = true)
    public Map<String, Object> overview() {
        List<Map<String, Object>> species = db.sql("""
                SELECT s.code,s.name,s.grade,s.rank_order,s.sci_name,s.water,s.zones,s.min_access,s.v2_price,s.v2_weight,s.v2_min_cm,s.v2_max_cm,
                       s.difficulty,s.color,s.visible,s.legacy,s.toxic,s.traits,s.shape,s.sources,s.modifiers,s.updated_at,
                       (SELECT count(*) FROM fish_collection c WHERE c.species_code=s.code) AS collectors,
                       (SELECT count(*) FROM sea_fish_catches f WHERE f.species_code=s.code AND f.status IN ('OWNED','SOLD','BUSINESS','AQUARIUM')) AS caught
                FROM fish_species s ORDER BY s.rank_order
                """).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", rs.getString("code"));
            m.put("name", rs.getString("name"));
            m.put("grade", rs.getString("grade"));
            m.put("rank", rs.getInt("rank_order"));
            m.put("sci", rs.getString("sci_name"));
            m.put("water", rs.getString("water"));
            m.put("zones", List.of(rs.getString("zones").split(",")));
            m.put("minAccess", rs.getString("min_access"));
            m.put("price", rs.getLong("v2_price"));
            m.put("weight", rs.getInt("v2_weight"));
            m.put("cm", List.of(rs.getInt("v2_min_cm"), rs.getInt("v2_max_cm")));
            m.put("difficulty", rs.getDouble("difficulty"));
            m.put("color", rs.getString("color"));
            m.put("visible", rs.getBoolean("visible"));
            m.put("legacy", rs.getBoolean("legacy"));
            m.put("toxic", rs.getBoolean("toxic"));
            m.put("traits", rs.getString("traits"));
            m.put("shape", rs.getString("shape"));
            m.put("sources", rs.getString("sources"));
            m.put("modifiers", rs.getString("modifiers"));
            m.put("collectors", rs.getLong("collectors"));
            m.put("caught", rs.getLong("caught"));
            return m;
        }).list();
        FishingRules table = rules.current();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("species", species);
        out.put("mix", table.mix());
        out.put("flags", flags.all());
        out.put("ruleVersion", FishingRules.RULE_VERSION);
        out.put("tableVersion", table.tableVersion());
        out.put("errors", table.validate());
        out.put("warnings", orderWarnings(table));
        return out;
    }

    /** 비싼 순(순위)과 기준가 순서가 어긋나면 경고 (저장은 막지 않음 — 원본 카탈로그 CI 가 순서를 막는다) */
    static List<String> orderWarnings(FishingRules table) {
        List<String> out = new ArrayList<>();
        List<FishingRules.Species> sorted = new ArrayList<>(table.species());
        sorted.sort((a, b) -> Integer.compare(a.rank(), b.rank()));
        for (int i = 1; i < sorted.size(); i++)
            if (sorted.get(i - 1).price() <= sorted.get(i).price())
                out.add("순위 " + sorted.get(i - 1).rank() + " " + sorted.get(i - 1).name() + " 기준가가 다음 순위보다 비싸지 않아요");
        return out;
    }

    @Transactional
    public Map<String, Object> updateSpecies(UUID admin, String code, SpeciesUpdate u) {
        String reason = reason(u == null ? null : u.reason());
        Map<String, Object> before = db.sql("SELECT name,grade,v2_price,v2_weight,visible FROM fish_species WHERE code=? FOR UPDATE").param(code)
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("name", rs.getString(1));
                    m.put("grade", rs.getString(2));
                    m.put("price", rs.getLong(3));
                    m.put("weight", rs.getInt(4));
                    m.put("visible", rs.getBoolean(5));
                    return m;
                }).optional().orElseThrow(() -> new ApiProblem(404, "FISH_SPECIES_NOT_FOUND", "없는 어종이에요."));
        if (u.name() != null && (u.name().isBlank() || u.name().length() > 40)) throw new ApiProblem(400, "FISH_NAME_INVALID", "이름은 1~40자예요.");
        if (u.grade() != null && !FishingRules.GRADES.contains(u.grade())) throw new ApiProblem(400, "FISH_GRADE_INVALID", "등급은 S+ S A B C 중 하나예요.");
        if (u.price() != null && (u.price() < 1 || u.price() > 100_000)) throw new ApiProblem(400, "FISH_PRICE_INVALID", "기준가는 1~100,000냥이에요.");
        if (u.name() != null && db.sql("SELECT EXISTS(SELECT 1 FROM fish_species WHERE name=? AND code<>?)").params(u.name().trim(), code)
                .query(Boolean.class).single()) throw new ApiProblem(400, "FISH_NAME_DUPLICATE", "같은 이름의 어종이 있어요.");
        if (u.weight() != null && (u.weight() < 0 || u.weight() > 10_000)) throw new ApiProblem(400, "FISH_WEIGHT_INVALID", "가중치는 0~10,000이에요.");
        db.sql("""
                UPDATE fish_species SET name=COALESCE(?,name),grade=COALESCE(?,grade),v2_price=COALESCE(?,v2_price),
                       v2_weight=COALESCE(?,v2_weight),visible=COALESCE(?,visible),updated_at=now() WHERE code=?
                """).params(u.name() == null ? null : u.name().trim(), u.grade(), u.price(), u.weight(), u.visible(), code).update();
        FishingRules next = rules.load();
        List<String> errors = next.validate();
        if (!errors.isEmpty()) throw new ApiProblem(400, "FISH_TABLE_INVALID", "확률표가 맞지 않아요: " + String.join(" · ", errors));
        audit.record(admin, "FISH_SPECIES_UPDATE", "FISH_SPECIES", code, reason, Map.of("before", before, "after", changes(u)));
        reloadAfterCommit();
        return Map.of("code", code, "tableVersion", next.tableVersion(), "warnings", orderWarnings(next));
    }

    @Transactional
    public Map<String, Object> updateMix(UUID admin, MixUpdate u) {
        String reason = reason(u == null ? null : u.reason());
        FishingRules.Access access;
        try {
            access = FishingRules.Access.valueOf(u.access());
        } catch (RuntimeException e) {
            throw new ApiProblem(400, "FISH_ACCESS_INVALID", "접근 방식은 SHORE · COASTAL_BOAT · OFFSHORE_BOAT 예요.");
        }
        Map<String, Double> p = u.percents() == null ? Map.of() : u.percents();
        if (!p.keySet().equals(Set.copyOf(FishingRules.GRADES)))
            throw new ApiProblem(400, "FISH_MIX_GRADES", "5등급(S+ S A B C) 확률을 모두 보내 주세요.");
        double sum = 0;
        for (var e : p.entrySet()) {
            if (e.getValue() == null || e.getValue() < 0 || e.getValue() > 100 || !Double.isFinite(e.getValue()))
                throw new ApiProblem(400, "FISH_MIX_RANGE", "확률은 0~100 사이예요.");
            sum += e.getValue();
        }
        if (Math.abs(sum - 100) > 0.001) throw new ApiProblem(400, "FISH_MIX_SUM", "등급 확률 합이 100이 아니에요 (지금 " + Math.round(sum * 1000) / 1000.0 + ").");
        Map<String, Double> before = rules.current().mix().get(access);
        for (var e : p.entrySet())
            db.sql("UPDATE fishing_grade_mix SET percent=? WHERE access=? AND grade=?")
                    .params(BigDecimal.valueOf(e.getValue()), access.name(), e.getKey()).update();
        FishingRules next = rules.load();
        if (!next.validate().isEmpty()) throw new ApiProblem(400, "FISH_TABLE_INVALID", String.join(" · ", next.validate()));
        audit.record(admin, "FISH_GRADE_MIX_UPDATE", "FISH_GRADE_MIX", access.name(), reason,
                Map.of("before", before == null ? Map.of() : before, "after", p));
        reloadAfterCommit();
        return Map.of("access", access.name(), "tableVersion", next.tableVersion());
    }

    @Transactional
    public Map<String, Boolean> setFlag(UUID admin, String code, FlagUpdate u) {
        String reason = reason(u == null ? null : u.reason());
        if (!FLAGS.contains(code) || u.enabled() == null) throw new ApiProblem(400, "FISH_FLAG_UNKNOWN", "모르는 기능 플래그예요.");
        if (!flags.set(code, u.enabled(), admin)) throw new ApiProblem(404, "FISH_FLAG_UNKNOWN", "기능 플래그가 없어요.");
        audit.record(admin, "FISH_FLAG_SET", "FISHING_FLAG", code, reason, Map.of("enabled", u.enabled()));
        return flags.all();
    }

    /**
     * 낚시 쉬어가기 해제 (오탐 구제): 쉬는 중이면 지금 풀고, "24시간 안에 또 걸리면 두 배" 횟수와 경고 기억도 지운다.
     * 쉬는 중이 아니면 200 changed:false, 감사 없음.
     */
    @Transactional
    public Map<String, Object> releasePace(UUID admin, UUID target, String reason) {
        String why = reason(reason);
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(target).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "PLAYER_NOT_FOUND", "없는 플레이어예요."));
        var until = db.sql("""
                UPDATE fishing_pace_state SET cooldown_until=NULL,cooldown_reasons=NULL,cooldown_count=0,last_cooldown_at=NULL,
                       warned_at=NULL,warn_reasons=NULL,updated_at=now()
                WHERE player_id=? AND cooldown_until > now()
                RETURNING player_id
                """).param(target).query(UUID.class).optional();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("changed", until.isPresent());
        if (until.isEmpty()) {
            com.ssafy.seoulisland.admin.AdminAuditLog.noChange();
            return out;
        }
        audit.record(admin, "FISH_PACE_RELEASE", "PLAYER", target, why, Map.of());
        return out;
    }

    /** 테스트(관리자 역할) 계정 도감 강제 등록 — 보상도 실제처럼 한 번 */
    @Transactional
    public Map<String, Object> forceRegister(UUID admin, UUID target, String code, String reason) {
        String why = reason(reason);
        requireTestAccount(target);
        if (rules.current().byCode(code) == null) throw new ApiProblem(404, "FISH_SPECIES_NOT_FOUND", "없는 어종이에요.");
        FishingRules.Species s = rules.current().byCode(code);
        // 대상 행을 잠가 두 관리자 · 두 번 누름을 줄 세운다. 이미 등록돼 있으면 200 changed:false, 감사 없음 (9번 2-c)
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(target).query(UUID.class).single();
        if (db.sql("SELECT EXISTS(SELECT 1 FROM fish_collection WHERE player_id = ? AND species_code = ?)")
                .params(target, code).query(Boolean.class).single()) {
            com.ssafy.seoulisland.admin.AdminAuditLog.noChange();
            Map<String, Object> same = new LinkedHashMap<>();
            same.put("changed", false);
            same.put("species", code);
            return same;
        }
        Map<String, Object> result = new LinkedHashMap<>(
                collection.register(target, UUID.randomUUID(), code, s.minCm(), "NORMAL", null, null));
        result.put("changed", true);
        audit.record(admin, "FISH_COLLECTION_FORCE_REGISTER", "PLAYER", target, why, Map.of("species", code));
        return result;
    }

    /**
     * 도감 모두 켜기 (운영자 QA, 아무 계정). 아직 없는 <b>공개</b> 어종을 최소 크기로 바로 넣는다 — 보상 경로
     * ({@link FishCollectionService#register}) 를 거치지 않아 냥 · 경험치 · 칭호가 없다.
     * 대신 추가한 어종의 최초 등록 · 모든 수집 단계 · 모든 구역 완성 보상 키를 0냥 · 0경험치 · 칭호 없음으로 미리 채워,
     * 나중에 새 어종을 잡을 때 그동안의 단계 · 구역 보상이 한꺼번에 소급 지급되지 않게 한다 (도감 초기화가 같이 지움).
     */
    @Transactional
    public Map<String, Object> unlockAll(UUID admin, UUID target, String reason) {
        String why = reason(reason);
        lockPlayer(target);
        FishingRules table = rules.current();
        List<String> added = new ArrayList<>();
        for (FishingRules.Species s : table.species()) {
            if (!s.visible()) continue;
            int n = db.sql("""
                    INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,first_zone,first_access,
                                                catch_count,best_cm,best_size_class,last_caught_at)
                    VALUES (?,?,now(),?,NULL,?,1,?,'NORMAL',now())
                    ON CONFLICT (player_id,species_code) DO NOTHING
                    """).params(target, s.code(), UUID.randomUUID(), UNLOCK_ACCESS, s.minCm()).update();
            if (n == 1) added.add(s.code());
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("added", added.size());
        if (added.isEmpty()) {
            AdminAuditLog.noChange();
            out.put("changed", false);
            return out;
        }
        int markers = 0;
        for (String code : added) markers += markClaimed(target, "first:" + code);
        // 단계 · 구역은 지금 닿았는지와 상관없이 모두 표시한다 — 숨긴 어종이 다시 공개돼 실제로 낚아도
        // 공짜로 채운 종 수 덕분에 단계 칭호 · 냥이 나가지 않게 (도감 초기화 뒤에는 다시 정상 지급)
        for (String code : FishCollectionService.milestoneCodes()) markers += markClaimed(target, code);
        for (String zone : table.species().stream().flatMap(s -> s.zones().stream())
                .collect(java.util.stream.Collectors.toCollection(java.util.LinkedHashSet::new)))
            markers += markClaimed(target, "zone:" + zone);
        out.put("changed", true);
        audit.record(admin, "FISH_COLLECTION_UNLOCK_ALL", "PLAYER", target, why,
                Map.of("added", added.size(), "species", added, "rewardMarkers", markers));
        return out;
    }

    /** 「모두 켜기」로 넣은 칸 표시 (first_access). 도감 모두 끄기가 이 칸만 지운다. */
    static final String UNLOCK_ACCESS = "ADMIN_ALL";

    /** 유저 상세 창 「물고기 도감 전부 보기」 스위치: 모두 켜기로 넣은 칸이 하나라도 있으면 켜짐 */
    @Transactional(readOnly = true)
    public Map<String, Object> unlockAllState(UUID target) {
        long n = db.sql("SELECT count(*) FROM fish_collection WHERE player_id=? AND first_access=?")
                .params(target, UNLOCK_ACCESS).query(Long.class).single();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", n > 0);
        out.put("unlocked", n);
        return out;
    }

    /**
     * 도감 모두 끄기 (운영자 QA, 아무 계정) — 「모두 켜기」로 넣고 그 뒤 실제로 낚지 않은 칸만 지운다. 직접 낚은 기록은 그대로.
     * 모두 켜기가 미리 채운 0냥 보상 표시(최초 등록 · 단계 · 구역)도 지워, 이후 실제로 낚으면 원래대로 보상을 받는다.
     */
    @Transactional
    public Map<String, Object> lockAll(UUID admin, UUID target, String reason) {
        String why = reason(reason);
        lockPlayer(target);
        List<String> removed = db.sql("""
                DELETE FROM fish_collection WHERE player_id=? AND first_access=? AND catch_count=1 RETURNING species_code
                """).params(target, UNLOCK_ACCESS).query(String.class).list();
        // 켠 뒤 실제로 또 낚은 어종은 진짜 기록으로 남긴다 (표시만 지움)
        int kept = db.sql("UPDATE fish_collection SET first_access=NULL WHERE player_id=? AND first_access=?")
                .params(target, UNLOCK_ACCESS).update();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("removed", removed.size());
        if (removed.isEmpty() && kept == 0) {
            AdminAuditLog.noChange();
            out.put("changed", false);
            return out;
        }
        int markers = 0;
        for (String code : removed)
            markers += db.sql("""
                    DELETE FROM fish_collection_rewards
                     WHERE player_id=? AND reward_code=? AND coins=0 AND xp=0 AND title_code IS NULL
                    """).params(target, "first:" + code).update();
        markers += db.sql("""
                DELETE FROM fish_collection_rewards
                 WHERE player_id=? AND (reward_code LIKE 'dex:%' OR reward_code LIKE 'dex2:%' OR reward_code LIKE 'zone:%') AND coins=0 AND xp=0 AND title_code IS NULL
                """).param(target).update();
        out.put("changed", true);
        audit.record(admin, "FISH_COLLECTION_LOCK_ALL", "PLAYER", target, why,
                Map.of("removed", removed.size(), "species", removed, "kept", kept, "rewardMarkers", markers));
        return out;
    }

    /**
     * 계정 도감 보기 (운영자 QA, 읽기 전용 · 감사 기록 없음). 플레이어 화면 도감({@link FishCollectionService#mine})과 같은 모양에
     * 대상 플레이어 정보와, 아직 안 잡은 어종도 운영자가 알아보도록 어종마다 {@code speciesName} 을 더한다.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> viewCollection(UUID target) {
        Map<String, Object> player = db.sql("SELECT id,nickname FROM players WHERE id=?").param(target).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getObject("id", UUID.class));
            m.put("nickname", rs.getString("nickname"));
            return m;
        }).optional().orElseThrow(() -> new ApiProblem(404, "PLAYER_NOT_FOUND", "없는 플레이어예요."));
        FishingRules table = rules.current();
        Map<String, Object> out = new LinkedHashMap<>(collection.mine(target));
        if (out.get("species") instanceof List<?> list) {
            List<Map<String, Object>> named = new ArrayList<>();
            for (Object o : list) {
                Map<String, Object> card = new LinkedHashMap<>();
                ((Map<?, ?>) o).forEach((k, v) -> card.put(String.valueOf(k), v));
                FishingRules.Species s = table.byCode(String.valueOf(card.get("code")));
                card.put("speciesName", s == null ? card.get("code") : s.name());
                named.add(card);
            }
            out.put("species", named);
        }
        out.put("player", player);
        return out;
    }

    /** 보상 없이 "이미 받음" 표시 (0냥 · 0경험치 · 칭호 없음). 이미 받은 진짜 보상은 그대로. */
    private int markClaimed(UUID player, String rewardCode) {
        return db.sql("""
                INSERT INTO fish_collection_rewards(player_id,reward_code,coins,xp,title_code) VALUES (?,?,0,0,NULL)
                ON CONFLICT (player_id,reward_code) DO NOTHING
                """).params(player, rewardCode).update();
    }

    /** 도감 초기화 (운영자 QA, 아무 계정) — 기록 · 보상 기록 · 도감 칭호를 지운다 (이미 받은 냥 · 경험치는 그대로) */
    @Transactional
    public Map<String, Object> resetCollection(UUID admin, UUID target, String reason) {
        String why = reason(reason);
        lockPlayer(target);
        int entries = db.sql("DELETE FROM fish_collection WHERE player_id=?").param(target).update();
        int rewards = db.sql("DELETE FROM fish_collection_rewards WHERE player_id=?").param(target).update();
        int titles = db.sql("DELETE FROM player_titles WHERE player_id=? AND code LIKE 'fishdex:%'").param(target).update();
        audit.record(admin, "FISH_COLLECTION_RESET", "PLAYER", target, why, Map.of("entries", entries, "rewards", rewards, "titles", titles));
        return Map.of("entries", entries, "rewards", rewards, "titles", titles);
    }

    /** 대상 행을 잠가 두 관리자 · 두 번 누름을 줄 세운다 */
    private void lockPlayer(UUID player) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(player).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404, "PLAYER_NOT_FOUND", "없는 플레이어예요."));
    }

    private void requireTestAccount(UUID player) {
        boolean ok = db.sql("""
                SELECT EXISTS(SELECT 1 FROM players p JOIN accounts a ON a.id=p.account_id WHERE p.id=? AND a.role='ADMIN')
                """).param(player).query(Boolean.class).single();
        if (!ok) throw new ApiProblem(403, "FISH_TEST_ACCOUNT_ONLY", "테스트(관리자 역할) 계정에만 쓸 수 있어요.");
    }

    private void reloadAfterCommit() {
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                    new org.springframework.transaction.support.TransactionSynchronization() {
                        @Override
                        public void afterCommit() {
                            rules.reload();
                        }
                    });
        } else {
            rules.reload();
        }
    }

    private static Map<String, Object> changes(SpeciesUpdate u) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (u.name() != null) m.put("name", u.name());
        if (u.grade() != null) m.put("grade", u.grade());
        if (u.price() != null) m.put("price", u.price());
        if (u.weight() != null) m.put("weight", u.weight());
        if (u.visible() != null) m.put("visible", u.visible());
        return m;
    }

    private static String reason(String reason) {
        return com.ssafy.seoulisland.admin.AdminReason.require(reason);
    }
}
