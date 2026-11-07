package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * 실제 유저 공개 채팅에서 말투 특징만 배우기 (2026-11-07 개정).
 *
 * <p>예전에는 사람 문장을 그대로 대사 후보로 넣었다. 이제는 원문을 저장하지 않고 집계만 남긴다
 * ({@code agent_chat_style_profile}): 존댓말 · 반말 비율, 평균 길이 구간, ㅋㅋ/ㅎㅎ · 이모티콘 빈도, 질문 · 감탄 비율,
 * 짧은 말 선호, 장소별 시간당 대화 수. AI 답변 프롬프트는 이 숫자만 참고한다.
 * <ul>
 *   <li>사람 말만: 에이전트 · 관리자 계정 제외, 개인 공간(space:) 제외</li>
 *   <li>숫자 · 링크 · @ · 닉네임 · 개인정보 · 금칙어가 든 말은 집계에서도 뺀다</li>
 *   <li>누가 했는지 · 원문은 남기지 않는다</li>
 * </ul>
 */
@Service
public class AgentUserChatLearning {

    static final Duration WINDOW = Duration.ofDays(30);
    static final int MAX_LEN = 80;
    static final int MIN_SAMPLES = 5;      // 장소별 집계는 이만큼 모여야 남긴다 (적으면 특정인이 드러날 수 있음)
    static final Pattern HANGUL = Pattern.compile("[가-힣ㄱ-ㅎㅏ-ㅣ]");
    static final Pattern UNSAFE = Pattern.compile("(\\d|https?|www\\.|\\.com|\\.kr|@|#|\\*|discord|카톡|오픈채팅|전화|번호)", Pattern.CASE_INSENSITIVE);
    static final Pattern POLITE = Pattern.compile(".*(요|니다|세요|죠|십시오|습니까|네요|에요|예요)[.!?~ㅎㅋㅠㅜ^ ]*$");
    static final Pattern LAUGH = Pattern.compile(".*(ㅋㅋ|ㅎㅎ).*");
    static final Pattern EMOTICON = Pattern.compile(".*(\\^\\^|\\^_\\^|ㅠㅠ|ㅜㅜ|:\\)|:D|;\\)|[\\x{1F300}-\\x{1FAFF}]|[\\x{2600}-\\x{27BF}]).*");

    record Line(UUID player, String place, String text, Instant at) {
    }

    /** 말투 집계 (원문 없음) */
    record Style(int samples, double polite, double casual, double avgLength, String lengthBucket, double laugh, double emoticon,
            double question, double exclaim, double shortRatio, double chatsPerHour) {
    }

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    private final boolean enabled;

    public AgentUserChatLearning(JdbcClient db, AgentAccounts accounts,
            @org.springframework.beans.factory.annotation.Value("${app.agents.chat-learning.enabled:true}") boolean enabled) {
        this.enabled = enabled;
        this.db = db;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    @Scheduled(initialDelay = 240_000, fixedDelay = 3_600_000)
    public void tick() {
        if (!enabled) return;
        try {
            learn();
        } catch (RuntimeException ignored) {
            // 다음 주기에 다시 (채팅 · 게임과 무관)
        }
    }

    /** 최근 공개 채팅에서 말투 집계를 다시 계산해 저장한다. 돌려주는 값: 읽은 사람 말 · 집계에 쓴 말 · 저장한 범위 수 */
    public Map<String, Object> learn() {
        Instant now = clock.instant();
        Instant since = now.minus(WINDOW);
        Set<UUID> excluded = new HashSet<>();
        accounts.players().forEach(row -> excluded.add((UUID) row.get("playerId")));
        excluded.addAll(db.sql("SELECT p.id FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.account_type <> 'REAL_USER'").query(UUID.class).list());
        List<Line> lines = db.sql("""
                SELECT player_id, place, text, at FROM island_chat_history
                WHERE at >= ? AND place NOT LIKE 'space:%' ORDER BY place, at, seq
                """).param(Timestamp.from(since)).query((rs, i) -> new Line(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getTimestamp(4).toInstant())).list().stream().filter(l -> !excluded.contains(l.player())).toList();
        Set<String> names = new HashSet<>(db.sql("SELECT lower(nickname) FROM players WHERE nickname IS NOT NULL AND length(nickname) >= 2")
                .query(String.class).list());
        double hours = Math.max(1, Duration.between(since, now).toHours());
        Map<String, List<String>> byScope = new LinkedHashMap<>();
        int used = 0;
        for (Line l : lines) {
            String text = clean(l.text());
            if (!usable(text, names)) continue;
            used++;
            byScope.computeIfAbsent("all", k -> new ArrayList<>()).add(text);
            if (l.place() != null && !l.place().isBlank()) byScope.computeIfAbsent("place:" + AgentMind.clip(l.place(), 50), k -> new ArrayList<>()).add(text);
        }
        int stored = 0;
        for (Map.Entry<String, List<String>> e : byScope.entrySet()) {
            if (e.getValue().size() < MIN_SAMPLES) continue;
            stored += save(e.getKey(), profile(e.getValue(), hours), now);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("humanLines", lines.size());
        out.put("usedLines", used);
        out.put("stored", stored);
        return out;
    }

    /** 순수 함수: 사람 말 목록 → 말투 집계 */
    static Style profile(List<String> texts, double hours) {
        int n = texts.size();
        if (n == 0) return new Style(0, 0, 0, 0, "short", 0, 0, 0, 0, 0, 0);
        int polite = 0, laugh = 0, emoticon = 0, question = 0, exclaim = 0, shortOnes = 0;
        long length = 0;
        for (String t : texts) {
            length += t.length();
            if (polite(t)) polite++;
            if (LAUGH.matcher(t).matches()) laugh++;
            if (EMOTICON.matcher(t).matches()) emoticon++;
            if (t.contains("?") || t.contains("？")) question++;
            if (t.contains("!")) exclaim++;
            if (t.length() <= 6) shortOnes++;
        }
        double avg = (double) length / n;
        String bucket = avg <= 8 ? "short" : avg <= 20 ? "medium" : "long";
        return new Style(n, ratio(polite, n), ratio(n - polite, n), Math.round(avg * 10) / 10.0, bucket, ratio(laugh, n), ratio(emoticon, n),
                ratio(question, n), ratio(exclaim, n), ratio(shortOnes, n), Math.round(n / Math.max(1, hours) * 100) / 100.0);
    }

    private static double ratio(int a, int n) {
        return Math.round((double) a / n * 100) / 100.0;
    }

    static boolean polite(String text) {
        return text != null && (POLITE.matcher(text.strip()).matches() || text.strip().matches("^(네|넵|예)[.!~ㅎㅋ ]*$"));
    }

    static String clean(String text) {
        return text == null ? "" : text.strip().replaceAll("\\s+", " ");
    }

    static boolean usable(String text, Set<String> names) {
        if (text.length() < 1 || text.length() > MAX_LEN || !HANGUL.matcher(text).find()) return false;
        if (UNSAFE.matcher(text).find() || AgentMemory.sensitive(text) || AgentUtterances.FORBIDDEN_TEXT.matcher(text).find()) return false;
        String lower = text.toLowerCase(Locale.ROOT);
        for (String n : names) if (lower.contains(n)) return false; // 다른 사람 이름이 든 말은 그 사람에게 한 말
        return true;
    }

    /** 말투 갈래: 존댓말 · 장난(ㅋㅋ) · 아주 짧음 · 반말 */
    static String styleOf(String text) {
        if (text.matches(".*(요|니다|세요)[.!?~ㅎㅠㅜ ]*$")) return "polite";
        if (text.matches(".*(ㅋㅋ|ㅎㅎ|ㅠㅠ|ㅜㅜ).*")) return "playful";
        if (text.length() <= 5) return "terse";
        return "casual";
    }

    private int save(String scope, Style s, Instant now) {
        return db.sql("""
                INSERT INTO agent_chat_style_profile(scope,samples,polite_ratio,casual_ratio,avg_length,length_bucket,laugh_ratio,emoticon_ratio,
                  question_ratio,exclaim_ratio,short_ratio,chats_per_hour,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT (scope) DO UPDATE SET samples=EXCLUDED.samples, polite_ratio=EXCLUDED.polite_ratio, casual_ratio=EXCLUDED.casual_ratio,
                  avg_length=EXCLUDED.avg_length, length_bucket=EXCLUDED.length_bucket, laugh_ratio=EXCLUDED.laugh_ratio,
                  emoticon_ratio=EXCLUDED.emoticon_ratio, question_ratio=EXCLUDED.question_ratio, exclaim_ratio=EXCLUDED.exclaim_ratio,
                  short_ratio=EXCLUDED.short_ratio, chats_per_hour=EXCLUDED.chats_per_hour, updated_at=EXCLUDED.updated_at
                """).params(scope, s.samples(), s.polite(), s.casual(), s.avgLength(), s.lengthBucket(), s.laugh(), s.emoticon(), s.question(),
                s.exclaim(), s.shortRatio(), s.chatsPerHour(), Timestamp.from(now)).update();
    }

    /** AI 프롬프트용 한 줄 요약 (숫자만, 원문 없음). 집계가 없으면 기본 안내 */
    public String summary(String place) {
        Style s = read(place == null ? null : "place:" + place);
        if (s == null) s = read("all");
        if (s == null) return "집계 없음 · 짧고 가볍게";
        return String.format(Locale.ROOT, "존댓말 %d%% · 반말 %d%% · 평균 %.0f자(%s) · ㅋㅋ/ㅎㅎ %d%% · 이모티콘 %d%% · 질문 %d%% · 감탄 %d%% · 아주 짧은 말 %d%%",
                pct(s.polite()), pct(s.casual()), s.avgLength(), switch (s.lengthBucket()) { case "short" -> "짧음"; case "long" -> "김"; default -> "보통"; },
                pct(s.laugh()), pct(s.emoticon()), pct(s.question()), pct(s.exclaim()), pct(s.shortRatio()));
    }

    private static int pct(double r) {
        return (int) Math.round(r * 100);
    }

    Style read(String scope) {
        if (scope == null) return null;
        return db.sql("""
                SELECT samples,polite_ratio,casual_ratio,avg_length,length_bucket,laugh_ratio,emoticon_ratio,question_ratio,exclaim_ratio,short_ratio,chats_per_hour
                FROM agent_chat_style_profile WHERE scope=?
                """).param(scope).query((rs, i) -> new Style(rs.getInt(1), rs.getDouble(2), rs.getDouble(3), rs.getDouble(4), rs.getString(5),
                rs.getDouble(6), rs.getDouble(7), rs.getDouble(8), rs.getDouble(9), rs.getDouble(10), rs.getDouble(11))).optional().orElse(null);
    }
}
