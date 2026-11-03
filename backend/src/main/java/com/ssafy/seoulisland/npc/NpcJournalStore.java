package com.ssafy.seoulisland.npc;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * 주민 공개 일지 (설계 ai-npc-world 7장 · S6): 주민과 플레이어 사이의 <b>게임 안 사건</b>만 — 같이 다녀옴 · 같이 놀이 · 부탁 들어줌.
 * 다른 플레이어가 그 사람의 닉네임을 말하며 물으면 주민이 이 일만 이야기한다. 대화 기억({@link NpcMemoryStore})은 여기 오지 않는다 (한 사람 몫 그대로).
 * subject 는 서버 데이터의 이름(장소 · 놀이 · 부탁)뿐이라 플레이어가 쓴 글이 다른 사람 프롬프트로 새지 않는다.
 * 실제 구현은 {@link NpcJournal} (DB {@code npc_journal}), 테스트 · DB 없는 실행은 {@link Local}.
 */
interface NpcJournalStore {

    String GO = "go", PLAY = "play", REQUEST = "request";
    /** 이보다 오래된 일은 말하지 않고 쓰기 때 지운다 */
    Duration KEEP = Duration.ofDays(30);
    /** 닉네임이 이보다 짧으면 말 속에서 찾지 않는다 (한 글자 닉네임이 아무 말에나 걸리지 않게) */
    int MIN_NAME = 2;

    /** 일 하나: 누구(닉네임) · 무슨 일 · 무엇 · 언제 */
    record Entry(UUID player, String nickname, String kind, String subject, Instant at) {
    }

    /** 일을 남긴다 (실패해도 게임은 그대로) */
    void record(String npcCode, UUID player, String kind, String subject);

    /** 이 주민의 최근 일 (최신 먼저, KEEP 안) — exclude 는 빼고 */
    List<Entry> recent(String npcCode, UUID exclude, int limit);

    /** 말 속에 닉네임이 나온 다른 플레이어들의 일 (한 사람당 최신 하나, 최신 먼저) */
    default List<Entry> mentioned(String npcCode, UUID me, String message, int limit) {
        if (message == null || message.isBlank()) {
            return List.of();
        }
        String said = message.replace(" ", "");
        Map<UUID, Entry> one = new java.util.LinkedHashMap<>();
        for (Entry e : recent(npcCode, me, 200)) {
            String name = e.nickname() == null ? "" : e.nickname().replace(" ", "");
            if (name.length() >= MIN_NAME && said.contains(name)) {
                one.putIfAbsent(e.player(), e);
            }
            if (one.size() >= limit) {
                break;
            }
        }
        return List.copyOf(one.values());
    }

    /** 메모리 일지 (테스트 · DB 없는 실행). 닉네임은 {@link #name} 으로 알려 준다 */
    final class Local implements NpcJournalStore {
        record Row(String npc, UUID player, String kind, String subject, Instant at) {
        }

        final List<Row> rows = new CopyOnWriteArrayList<>();
        final Map<UUID, String> names = new ConcurrentHashMap<>();
        private final java.time.Clock clock;

        Local() {
            this(java.time.Clock.systemUTC());
        }

        Local(java.time.Clock clock) {
            this.clock = clock;
        }

        Local name(UUID player, String nickname) {
            names.put(player, nickname);
            return this;
        }

        @Override
        public void record(String npcCode, UUID player, String kind, String subject) {
            rows.add(new Row(npcCode, player, kind, subject, clock.instant()));
        }

        @Override
        public List<Entry> recent(String npcCode, UUID exclude, int limit) {
            Instant since = clock.instant().minus(KEEP);
            List<Entry> out = new ArrayList<>();
            for (Row r : rows) {
                if (r.npc().equals(npcCode) && !r.player().equals(exclude) && r.at().isAfter(since)) {
                    out.add(new Entry(r.player(), names.get(r.player()), r.kind(), r.subject(), r.at())); // 닉네임은 읽을 때 (DB 와 같게)
                }
            }
            out.sort(Comparator.comparing(Entry::at).reversed());
            return out.subList(0, Math.min(limit, out.size()));
        }
    }
}
