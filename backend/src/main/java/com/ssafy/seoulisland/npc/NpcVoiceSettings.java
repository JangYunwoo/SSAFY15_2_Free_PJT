package com.ssafy.seoulisland.npc;

import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import com.ssafy.seoulisland.mvp.ApiProblem;

@Component
class NpcVoiceSettings {
    record Settings(String gender, String age, String tone, String style, Double speed, Long seed) {
        void validate() {
            if (gender == null || age == null || tone == null || style == null || !Set.of("male", "female").contains(gender) || !Set.of("child", "teenager", "young_adult", "middle_aged", "elderly").contains(age)
                    || !Set.of("very_low", "low", "moderate", "high", "very_high").contains(tone)
                    || !Set.of("normal", "whisper").contains(style) || speed == null || !Double.isFinite(speed) || speed < 0.5 || speed > 2
                    || seed == null || seed < 0 || seed > 2147483647L) {
                throw new ApiProblem(400, "INVALID_VOICE_SETTINGS", "목소리 설정이 올바르지 않아요.");
            }
        }
    }
    static Settings parse(tools.jackson.databind.JsonNode node) {
        if (node == null || !node.isObject() || node.size() != 6 || !node.path("gender").isString()
                || !node.path("age").isString() || !node.path("tone").isString() || !node.path("style").isString()
                || !node.path("speed").isNumber()) throw invalid();
        long seed = integer(node.path("seed"), 2147483647L);
        Settings settings = new Settings(node.path("gender").asString(), node.path("age").asString(), node.path("tone").asString(),
                node.path("style").asString(), node.path("speed").asDouble(), seed);
        settings.validate();
        return settings;
    }
    static long integer(tools.jackson.databind.JsonNode node, long max) {
        if (node == null || !node.isNumber() || !node.toString().matches("0|[1-9][0-9]*")) throw invalid();
        try {
            long value = Long.parseLong(node.toString());
            if (value > max) throw invalid();
            return value;
        } catch (NumberFormatException e) { throw invalid(); }
    }
    private static ApiProblem invalid() { return new ApiProblem(400, "INVALID_VOICE_SETTINGS", "목소리 설정이 올바르지 않아요."); }
    private record DefaultVoice(String gender, String tone, long seed) { }
    private static final Map<String, DefaultVoice> DEFAULTS = Map.of(
        "seohyun", new DefaultVoice("female", "high", 101), "yujin", new DefaultVoice("female", "moderate", 102),
        "dohyun", new DefaultVoice("male", "low", 103), "woojoo", new DefaultVoice("male", "very_low", 104),
        "seoa", new DefaultVoice("female", "moderate", 105), "jinuk", new DefaultVoice("male", "low", 106));
    static Set<String> supportedCodes() { return DEFAULTS.keySet(); }
    static boolean supports(String code) { return code != null && DEFAULTS.containsKey(code); }
    record Entry(String sample, Settings settings, long revision, boolean customized) { }
    private final JdbcTemplate jdbc;
    NpcVoiceSettings(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    Entry get(String code) {
        if (!supports(code)) throw new ApiProblem(404, "NPC_NOT_FOUND", "목소리 설정을 지원하지 않는 주민이에요.");
        var profile = NpcVoices.find(code).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "목소리 프로필이 없는 주민이에요."));
        var rows = jdbc.query("SELECT gender, age, tone, style, speed, seed, revision FROM npc_voice_settings WHERE npc_code = ?",
            (rs, n) -> new Entry(profile.sample(), new Settings(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getDouble(5), rs.getLong(6)), rs.getLong(7), true), code);
        return rows.isEmpty() ? new Entry(profile.sample(), defaults(code, profile.server().speed()), 0, false) : rows.getFirst();
    }
    Settings customized(String code) {
        if (!supports(code)) return null;
        Entry entry = get(code);
        return entry.customized() ? entry.settings() : null;
    }
    Entry save(String code, Settings s, Long revision) {
        get(code);
        if (s == null || revision == null || revision < 0) throw new ApiProblem(400, "INVALID_VOICE_SETTINGS", "목소리 설정이 올바르지 않아요.");
        s.validate();
        int changed;
        if (revision == 0) {
            changed = jdbc.update("INSERT INTO npc_voice_settings (npc_code, gender, age, tone, style, speed, seed, revision) VALUES (?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (npc_code) DO NOTHING", code, s.gender(), s.age(), s.tone(), s.style(), s.speed(), s.seed());
        } else {
            changed = jdbc.update("UPDATE npc_voice_settings SET gender=?, age=?, tone=?, style=?, speed=?, seed=?, revision=revision+1 WHERE npc_code=? AND revision=?", s.gender(), s.age(), s.tone(), s.style(), s.speed(), s.seed(), code, revision);
        }
        if (changed == 0) throw new ApiProblem(409, "VOICE_SETTINGS_CONFLICT", "목소리 설정이 변경되었어요. 다시 불러와 주세요.");
        return get(code);
    }
    private static Settings defaults(String code, double speed) {
        var values = DEFAULTS.get(code);
        return new Settings(values.gender(), "young_adult", values.tone(), "normal", speed, values.seed());
    }
}
