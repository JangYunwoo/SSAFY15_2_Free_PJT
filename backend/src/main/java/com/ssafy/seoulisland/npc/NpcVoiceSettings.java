package com.ssafy.seoulisland.npc;

import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.sql.ResultSet;
import java.sql.SQLException;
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
    private record DefaultVoice(String gender, String age, String tone, long seed) { }
    private static final Map<String, DefaultVoice> DEFAULTS = Map.ofEntries(
        Map.entry("seohyun", new DefaultVoice("female", "young_adult", "high", 101)),
        Map.entry("yujin", new DefaultVoice("female", "young_adult", "moderate", 102)),
        Map.entry("dohyun", new DefaultVoice("male", "young_adult", "low", 103)),
        Map.entry("woojoo", new DefaultVoice("male", "young_adult", "very_low", 104)),
        Map.entry("seoa", new DefaultVoice("female", "young_adult", "moderate", 105)),
        Map.entry("jinuk", new DefaultVoice("male", "young_adult", "low", 106)),
        Map.entry("actor", new DefaultVoice("female", "young_adult", "high", 107)),
        Map.entry("catchball", new DefaultVoice("male", "young_adult", "low", 108)),
        Map.entry("chicken", new DefaultVoice("male", "middle_aged", "low", 109)),
        Map.entry("claw", new DefaultVoice("male", "elderly", "low", 110)),
        Map.entry("fish", new DefaultVoice("male", "young_adult", "low", 111)),
        Map.entry("fruit", new DefaultVoice("female", "middle_aged", "moderate", 112)),
        Map.entry("garden", new DefaultVoice("female", "young_adult", "moderate", 113)),
        Map.entry("gunner", new DefaultVoice("male", "young_adult", "low", 114)),
        Map.entry("locks", new DefaultVoice("female", "young_adult", "high", 115)),
        Map.entry("parade", new DefaultVoice("female", "young_adult", "very_high", 116)));
    static Set<String> supportedCodes() { return DEFAULTS.keySet(); }
    static boolean supports(String code) { return code != null && DEFAULTS.containsKey(code); }
    static boolean routesToOmniVoice(String code) { return supports(code) || "rangi".equals(code); }

    record Entry(String sample, Settings settings, long revision, boolean customized, boolean referenceSaved) { }
    record Reference(byte[] wav, String text) { }
    record Voice(Settings settings, Reference reference) { }
    private record SavedReference(long revision, Reference reference) { }

    private static final String COLUMNS = "gender, age, tone, style, speed, seed, revision";
    private final Map<String, SavedReference> references = new ConcurrentHashMap<>();
    private final JdbcTemplate jdbc;
    NpcVoiceSettings(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    Entry get(String code) {
        var profile = profile(code);
        var rows = jdbc.query("SELECT " + COLUMNS + ", reference_wav IS NOT NULL FROM npc_voice_settings WHERE npc_code = ?",
            (rs, n) -> new Entry(profile.sample(), readSettings(rs), rs.getLong(7), true, rs.getBoolean(8)), code);
        return rows.isEmpty() ? new Entry(profile.sample(), defaults(code, profile.server().speed()), 0, false, false) : rows.getFirst();
    }
    Voice customized(String code) {
        if (!supports(code)) return null;
        var cached = references.get(code);
        var rows = jdbc.query("SELECT " + COLUMNS + ", CASE WHEN revision = ? THEN NULL ELSE reference_wav END, reference_text FROM npc_voice_settings WHERE npc_code = ?",
            (rs, n) -> {
                long revision = rs.getLong(7);
                Reference reference = null;
                if (rs.getString(9) != null) {
                    if (cached != null && cached.revision() == revision) {
                        reference = cached.reference();
                    } else {
                        reference = new Reference(rs.getBytes(8), rs.getString(9));
                        var loaded = new SavedReference(revision, reference);
                        references.compute(code, (key, previous) -> previous != null && previous.revision() >= revision ? previous : loaded);
                    }
                }
                return new Voice(readSettings(rs), reference);
            }, cached == null ? -1 : cached.revision(), code);
        return rows.isEmpty() ? null : rows.getFirst();
    }
    private static Settings readSettings(ResultSet rs) throws SQLException {
        return new Settings(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getDouble(5), rs.getLong(6));
    }

    Entry save(String code, Settings s, Long revision) {
        return save(code, s, revision, null);
    }
    Entry save(String code, Settings s, Long revision, Reference reference) {
        profile(code);
        if (s == null || revision == null || revision < 0) throw new ApiProblem(400, "INVALID_VOICE_SETTINGS", "목소리 설정이 올바르지 않아요.");
        s.validate();
        byte[] wav = reference == null ? null : reference.wav();
        String text = reference == null ? null : reference.text();
        int changed;
        if (revision == 0) {
            changed = jdbc.update("INSERT INTO npc_voice_settings (npc_code, gender, age, tone, style, speed, seed, revision, reference_wav, reference_text) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT (npc_code) DO NOTHING", code, s.gender(), s.age(), s.tone(), s.style(), s.speed(), s.seed(), wav, text);
        } else {
            changed = jdbc.update("UPDATE npc_voice_settings SET gender=?, age=?, tone=?, style=?, speed=?, seed=?, reference_wav=?, reference_text=?, revision=revision+1 WHERE npc_code=? AND revision=?", s.gender(), s.age(), s.tone(), s.style(), s.speed(), s.seed(), wav, text, code, revision);
        }
        if (changed == 0) throw new ApiProblem(409, "VOICE_SETTINGS_CONFLICT", "목소리 설정이 변경되었어요. 다시 불러와 주세요.");
        return get(code);
    }
    static NpcVoices.Profile profile(String code) {
        if (!supports(code)) throw new ApiProblem(404, "NPC_NOT_FOUND", "목소리 설정을 지원하지 않는 주민이에요.");
        return NpcVoices.find(code).orElseThrow(() -> new ApiProblem(404, "NPC_NOT_FOUND", "목소리 프로필이 없는 주민이에요."));
    }

    static Settings defaults(String code, double speed) {
        var values = DEFAULTS.get(code);
        return new Settings(values.gender(), values.age(), values.tone(), "normal", speed, values.seed());
    }
}
