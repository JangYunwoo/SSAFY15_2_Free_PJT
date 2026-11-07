package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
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
 * 실제 유저 공개 채팅에서 말투 배우기 (2026-11-07).
 *
 * <p>에이전트가 고정 문장("그래도 간다" 같은) 대신 사람들이 실제로 쓰는 말을 하게 한다. 1시간마다 최근 30일 공개 채팅을 읽어
 * 대사 후보({@code agent_utterance_templates}, source {@code user_chat})로 넣는다.
 * <ul>
 *   <li>사람 말만: 에이전트 · 관리자 계정 제외, 개인 공간(space:) 제외</li>
 *   <li>안전: 금칙어 가림(*) · 숫자 · 링크 · @ · 닉네임이 든 말 · 개인정보 · 운영 말투는 버린다</li>
 *   <li>베끼기 방지: 13자 이상은 서로 다른 사람 2명 이상이 한 말만. 누가 했는지는 남기지 않는다</li>
 *   <li>답 후보: 다른 사람 말 뒤 30초 안에 같은 곳에서 나온 사람 답 → 앞 말의 의도(인사 · 뭐해 · 초대 …)의 답</li>
 *   <li>잡담 후보(SMALL_TALK): 질문이 아니고 특정 의도가 없는 말 → 먼저 거는 혼잣말</li>
 * </ul>
 * 품질 점수를 씨앗 대사보다 높게 둬서 같은 조건이면 유저 말투를 먼저 고른다. 관리자 대사 화면에서 끌 수 있다.
 */
@Service
public class AgentUserChatLearning {

    static final Duration WINDOW = Duration.ofDays(30);
    static final Duration PAIR_GAP = Duration.ofSeconds(30);
    static final int SHORT_MAX = 12;       // 이 길이 이하는 한 사람만 했어도 쓴다 (흔한 짧은 말)
    static final int MIN_SPEAKERS = 2;     // 그보다 길면 서로 다른 사람 2명 이상
    static final int MAX_LEN = 40;
    static final int QUALITY = 92;
    static final int MAX_NEW_PER_RUN = 400;
    static final Pattern HANGUL = Pattern.compile("[가-힣ㄱ-ㅎㅏ-ㅣ]");
    static final Pattern UNSAFE = Pattern.compile("(\\d|https?|www\\.|\\.com|\\.kr|@|#|\\*|discord|카톡|오픈채팅|전화|번호)", Pattern.CASE_INSENSITIVE);
    /** 답 후보로 배우는 앞 말의 의도 (호명은 이름이 들어가서 뺀다) */
    static final Set<String> REPLY_INTENTS = Set.of("GREETING", "WHAT_DOING", "WHERE_ARE_YOU", "WHY", "INVITE", "ACTIVITY_COMMENT",
            "GOAL_PROGRESS", "RECENT_EVENT", "ACKNOWLEDGE");
    static final Set<String> SMALL_TALK_FROM = Set.of("UNKNOWN", "ACTIVITY_COMMENT", "RECENT_EVENT");

    record Line(UUID player, String place, String text, Instant at) {
    }

    record Learned(String intent, String style, String text) {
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

    /** 최근 공개 채팅에서 배워 후보로 넣는다. 돌려주는 값: 읽은 사람 말 · 후보 · 새로 넣은 수 */
    public Map<String, Object> learn() {
        Instant since = clock.instant().minus(WINDOW);
        Set<UUID> excluded = new HashSet<>();
        accounts.players().forEach(row -> excluded.add((UUID) row.get("playerId")));
        excluded.addAll(db.sql("SELECT p.id FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.role='ADMIN'").query(UUID.class).list());
        List<Line> lines = db.sql("""
                SELECT player_id, place, text, at FROM island_chat_history
                WHERE at >= ? AND place NOT LIKE 'space:%' ORDER BY place, at, seq
                """).param(Timestamp.from(since)).query((rs, i) -> new Line(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getTimestamp(4).toInstant())).list().stream().filter(l -> !excluded.contains(l.player())).toList();
        Set<String> names = new HashSet<>(db.sql("SELECT lower(nickname) FROM players WHERE nickname IS NOT NULL AND length(nickname) >= 2")
                .query(String.class).list());
        List<Learned> learned = extract(lines, names);
        int stored = 0;
        for (Learned l : learned) {
            if (stored >= MAX_NEW_PER_RUN) break;
            stored += insert(l);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("humanLines", lines.size());
        out.put("candidates", learned.size());
        out.put("stored", stored);
        return out;
    }

    /** 순수 함수: 사람 채팅 줄(장소 · 시간순) → 배울 후보 */
    static List<Learned> extract(List<Line> lines, Set<String> names) {
        Map<String, Set<UUID>> speakers = new HashMap<>();
        for (Line l : lines) speakers.computeIfAbsent(key(l.text()), k -> new HashSet<>()).add(l.player());
        Map<String, Learned> out = new LinkedHashMap<>();
        for (int i = 0; i < lines.size(); i++) {
            Line b = lines.get(i);
            String text = clean(b.text());
            if (!usable(text, names) || !common(text, speakers.getOrDefault(key(text), Set.of()).size())) continue;
            String style = styleOf(text);
            Line a = i > 0 ? lines.get(i - 1) : null;
            boolean reply = a != null && a.place().equals(b.place()) && !a.player().equals(b.player())
                    && !Duration.between(a.at(), b.at()).isNegative() && Duration.between(a.at(), b.at()).compareTo(PAIR_GAP) <= 0;
            if (reply) {
                String asked = AgentUtterances.classify(a.text(), null);
                if (REPLY_INTENTS.contains(asked)) out.putIfAbsent(asked + "|" + style + "|" + key(text), new Learned(asked, style, text));
            }
            String own = AgentUtterances.classify(text, null);
            if (SMALL_TALK_FROM.contains(own) && !text.contains("?") && !text.contains("？"))
                out.putIfAbsent("SMALL_TALK|" + style + "|" + key(text), new Learned("SMALL_TALK", style, text));
        }
        return new ArrayList<>(out.values());
    }

    static String clean(String text) {
        return text == null ? "" : text.strip().replaceAll("\\s+", " ");
    }

    static String key(String text) {
        return clean(text).toLowerCase(Locale.ROOT).replaceAll("[\\s.!~]", "");
    }

    static boolean common(String text, int distinctSpeakers) {
        return text.length() <= SHORT_MAX ? distinctSpeakers >= 1 : distinctSpeakers >= MIN_SPEAKERS;
    }

    static boolean usable(String text, Set<String> names) {
        if (text.length() < 2 || text.length() > MAX_LEN || !HANGUL.matcher(text).find()) return false;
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

    private int insert(Learned l) {
        String normalized = AgentUtterances.normalize(l.text());
        String hash = AgentUtterances.hash(l.intent(), l.style(), normalized);
        String group = "USER_" + hash.substring(0, 12).toUpperCase(Locale.ROOT);
        return db.sql("""
                INSERT INTO agent_utterance_templates(intent,meaning_group,speech_style,text,normalized_text,text_hash,quality_score,source,review_status,language)
                VALUES (?,?,?,?,?,?,?,'user_chat','approved','ko') ON CONFLICT (text_hash) DO NOTHING
                """).params(l.intent(), group, l.style(), l.text(), normalized, hash, QUALITY).update();
    }
}
