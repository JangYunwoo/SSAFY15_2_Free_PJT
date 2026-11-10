package com.ssafy.seoulisland.game.room;

import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ssafy.seoulisland.island.ChatSensitive;
import com.ssafy.seoulisland.island.ChatSpamGuard;

/**
 * 게임방 하나의 채팅 (배틀로얄 방 채팅과 같은 규칙). 같은 방 참가자 모두에게 보인다.
 *
 * <ul>
 *   <li>1~80자 · 제어 문자 없음 · 민감 정보(전화번호 등) 가림 — 어기면 IllegalArgumentException (보낸 사람에게만 denied)</li>
 *   <li>한 사람 0.5초에 한 줄 (더 빠른 줄은 조용히 버림) · 도배 막기 {@link ChatSpamGuard}</li>
 *   <li>최근 30줄을 기억해 새로 붙은 사람에게 보여 준다</li>
 * </ul>
 *
 * <p>보내기는 두 단계: {@link #begin} (방 잠금 안 · 검사) → 금칙어 · 기록({@link RoomChatModeration}, DB 를 쓰므로 잠금 밖) → {@link #finish} (번호 매겨 기억).
 */
public final class RoomChat {
    public static final int MAX_LENGTH = 80;
    static final int KEEP = 30;
    static final long MIN_GAP_MS = 500;

    /** 검사를 통과한 한 줄 (아직 금칙어 거르기 전) */
    public record Draft(UUID player, String name, String text) {
    }

    private static final class Sender {
        long last = Long.MIN_VALUE / 2;
        final ChatSpamGuard.State spam = new ChatSpamGuard.State();
    }

    private final ArrayDeque<Map<String, Object>> lines = new ArrayDeque<>();
    private final Map<UUID, Sender> senders = new HashMap<>();
    private long sequence;

    /** 검사. 너무 빠른 줄은 null (버림) */
    public synchronized Draft begin(UUID player, String name, String raw, long now, ChatSpamGuard spam) {
        String text = ChatSensitive.mask(clean(raw));
        if (text.isEmpty() || text.codePointCount(0, text.length()) > MAX_LENGTH || text.codePoints().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("채팅은 1~80자로 입력해 주세요");
        }
        Sender sender = senders.computeIfAbsent(player, id -> new Sender());
        if (now - sender.last < MIN_GAP_MS) {
            return null;
        }
        sender.last = now;
        String refusal = spam.check(sender.spam, text, now);
        if (refusal != null) {
            throw new IllegalArgumentException(refusal);
        }
        return new Draft(player, name, text);
    }

    /** 걸러진 글로 한 줄을 남기고 돌려준다: {id, seq, name, sender, text, at, scope:"all", team:0} */
    public synchronized Map<String, Object> finish(Draft draft, String text, long now) {
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("id", draft.player());
        line.put("seq", ++sequence);
        line.put("name", draft.name());
        line.put("sender", draft.name());
        line.put("text", text);
        line.put("at", now);
        line.put("scope", "all");
        line.put("team", 0);
        lines.addLast(line);
        while (lines.size() > KEEP) {
            lines.removeFirst();
        }
        return line;
    }

    /** 최근 줄 (오래된 것부터) */
    public synchronized List<Map<String, Object>> history() {
        return List.copyOf(lines);
    }

    static String clean(String value) {
        return value == null ? "" : Normalizer.normalize(value, Normalizer.Form.NFKC).strip().replaceAll("\\s+", " ");
    }
}
