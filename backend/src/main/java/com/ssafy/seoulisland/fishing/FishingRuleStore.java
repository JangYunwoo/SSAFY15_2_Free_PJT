package com.ssafy.seoulisland.fishing;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 확률표를 DB(fish_species · fishing_grade_mix)에서 읽어 메모리에 둔다. 처음 쓸 때 읽고,
 * 관리자가 바꾸면 {@link #reload()} 로 새 표를 통째로 갈아 끼운다 (읽는 쪽은 언제나 완성된 표 하나를 본다).
 */
@Component
public class FishingRuleStore {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final JdbcClient db;
    private volatile FishingRules current;

    public FishingRuleStore(JdbcClient db) {
        this.db = db;
    }

    public FishingRules current() {
        FishingRules rules = current;
        if (rules == null) {
            synchronized (this) {
                if (current == null) current = load();
                rules = current;
            }
        }
        return rules;
    }

    public synchronized FishingRules reload() {
        current = load();
        return current;
    }

    FishingRules load() {
        List<FishingRules.Species> species = db.sql("""
                SELECT code,name,grade,rank_order,water,zones,min_access,v2_min_cm,v2_max_cm,v2_weight,difficulty,v2_price,visible,color,modifiers
                FROM fish_species ORDER BY rank_order, code
                """).query((rs, i) -> {
            JsonNode m = JSON.readTree(rs.getString("modifiers"));
            return new FishingRules.Species(rs.getString("code"), rs.getString("name"), rs.getString("grade"), rs.getInt("rank_order"),
                    rs.getString("water"), new LinkedHashSet<>(Arrays.asList(rs.getString("zones").split(","))),
                    FishingRules.Access.valueOf(rs.getString("min_access")), rs.getInt("v2_min_cm"), rs.getInt("v2_max_cm"),
                    rs.getInt("v2_weight"), rs.getDouble("difficulty"), rs.getLong("v2_price"), rs.getBoolean("visible"), rs.getString("color"),
                    FishingRules.night(m), FishingRules.seasons(m), FishingRules.baits(m));
        }).list();
        Map<FishingRules.Access, Map<String, Double>> mix = new LinkedHashMap<>();
        db.sql("SELECT access,grade,percent FROM fishing_grade_mix ORDER BY access,grade").query((rs, i) -> {
            mix.computeIfAbsent(FishingRules.Access.valueOf(rs.getString("access")), a -> new LinkedHashMap<>())
                    .put(rs.getString("grade"), rs.getBigDecimal("percent").doubleValue());
            return null;
        }).list();
        return new FishingRules(species, mix);
    }
}
