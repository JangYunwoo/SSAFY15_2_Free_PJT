package com.ssafy.seoulisland.npc;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 주민 부탁 · 단짝 선물 저장 (설계 14-2 11단계). 실제 구현은 {@link NpcRequestRows} (DB {@code npc_requests} · {@code npc_gifts} · 냥 원장),
 * 테스트는 {@link Local} (메모리, 냥은 숫자만).
 *
 * <p>부탁 한 줄: open(받음) → ready(했음 — 주민에게 돌아가 알리면 끝) → done(냥 받음). 가져다주기는 건넬 때 바로 done.
 * 같은 줄은 한 번만 done 이 되고 그때만 냥이 들어간다 (멱등).
 */
interface NpcRequestStore {

    String OPEN = "open", READY = "ready", DONE = "done";

    /**
     * 부탁 한 줄.
     *
     * @param requestId 데이터 부탁 id (짧은 이름, {@link NpcRequests#find})
     * @param goal      kind 마다 할 것 ({@link NpcRequests.Request#goal})
     * @param bells     done 때 받은 냥
     */
    record Row(UUID id, String npc, long day, String requestId, String kind, String goal, String state, int bells, Instant askedAt) {
        boolean done() {
            return DONE.equals(state);
        }
    }

    /** 끝낸 부탁의 냥 (실제 하루 상한으로 줄었으면 0 일 수 있음) · 받은 뒤 잔액 (메모리 저장소는 null) */
    record Paid(int bells, Long balance) {
    }

    /**
     * 이 주민 쪽 지금 줄: 아직 안 끝난 부탁(실제 하루 since 뒤에 받은 것) 중 가장 최근 → 없으면 이 섬 날짜(day)의 줄 → 없으면 null.
     * since 전에 받고 못 끝낸 부탁은 사라진 것으로 본다 (다음 섬 날짜에 새 부탁)
     */
    Row current(UUID player, String npc, long day, Instant since);

    /** 이 회원의 아직 안 끝난 부탁 전부 (since 뒤에 받은 것, 수첩 카드에 한 줄씩) */
    List<Row> openOf(UUID player, Instant since);

    /** 새 부탁 (이 섬 날짜 줄이 이미 있으면 false — 섬 하루 한 번) */
    boolean open(UUID player, String npc, long day, NpcRequests.Request r, Instant now);

    /**
     * 했음: 이 회원의 열린 부탁 중 kind · goal 이 맞는 것 (npc 가 있으면 그 주민 부탁만, since 뒤에 받은 것만) → ready.
     * 바뀐 부탁의 주민 code 들을 돌려준다
     */
    List<String> progress(UUID player, String kind, String goal, String npc, Instant since);

    /**
     * 끝: ready 줄 (가져다주기면 열린 줄 — 작물 하나를 가방에서 뺌)을 done 으로 하고 냥을 준다 (실제 하루 since 뒤 받은 부탁 냥 합이 dayCap 까지).
     * 이미 done 이거나 아직 못 끝내는 줄이면 null. 작물이 모자라면 {@code 422 INSUFFICIENT_ITEM}
     */
    Paid finish(UUID player, Row row, int bells, int dayCap, Instant since, Instant now);

    /** 본인의 아직 보상을 받지 않은 부탁만 포기. 없는 id 재전송은 아무 효과가 없다. */
    void abandon(UUID player, UUID requestId);

    /** 이 주민에게서 단짝 선물을 받았나 */
    boolean gifted(UUID player, String npc);

    /** 단짝 선물: 처음이면 아이템을 주고 true, 이미 받았으면 아무것도 안 하고 false */
    boolean gift(UUID player, String npc, String item);

    /**
     * since 이후 같은 부탁에 냥이 두 번 넘게 나간 부탁 수 (6단계 관리자 경고, 0 이어야 한다). 멱등 키 · 행 잠금이 막지만
     * 다른 경로(관리자 수동 지급 등)로 섞였는지 운영 화면에서 바로 보게 한다. 테스트 저장소는 0
     */
    default long duplicateRewards(Instant since) {
        return 0;
    }

    /** 메모리에 두는 부탁 (테스트 · DB 없는 실행). items: 회원별 가방 작물 수 (가져다주기) · coins: 받은 냥 */
    final class Local implements NpcRequestStore {
        final Map<String, Row> rows = new ConcurrentHashMap<>();
        final Map<String, Instant> doneAt = new ConcurrentHashMap<>();
        final Map<String, String> gifts = new ConcurrentHashMap<>();
        final Map<String, Integer> items = new ConcurrentHashMap<>();
        final Map<UUID, Long> coins = new ConcurrentHashMap<>();

        private static String key(UUID player, String npc, long day) {
            return player + ":" + npc + ":" + day;
        }

        @Override
        public synchronized Row current(UUID player, String npc, long day, Instant since) {
            Row open = rows.entrySet().stream().filter(e -> e.getKey().startsWith(player + ":" + npc + ":")).map(Map.Entry::getValue)
                    .filter(r -> !r.done() && !r.askedAt().isBefore(since))
                    .max(Comparator.comparing(Row::askedAt)).orElse(null);
            return open != null ? open : rows.get(key(player, npc, day));
        }

        @Override
        public synchronized List<Row> openOf(UUID player, Instant since) {
            return rows.entrySet().stream().filter(e -> e.getKey().startsWith(player + ":")).map(Map.Entry::getValue)
                    .filter(r -> !r.done() && !r.askedAt().isBefore(since)).toList();
        }

        @Override
        public synchronized boolean open(UUID player, String npc, long day, NpcRequests.Request r, Instant now) {
            return rows.putIfAbsent(key(player, npc, day), new Row(UUID.randomUUID(), npc, day, r.id(), r.kind(), r.goal(), OPEN, 0, now)) == null;
        }

        @Override
        public synchronized List<String> progress(UUID player, String kind, String goal, String npc, Instant since) {
            List<String> out = new ArrayList<>();
            rows.replaceAll((k, r) -> {
                if (k.startsWith(player + ":") && OPEN.equals(r.state()) && r.kind().equals(kind) && r.goal().equals(goal)
                        && (npc == null || r.npc().equals(npc)) && !r.askedAt().isBefore(since)) {
                    out.add(r.npc());
                    return new Row(r.id(), r.npc(), r.day(), r.requestId(), r.kind(), r.goal(), READY, 0, r.askedAt());
                }
                return r;
            });
            return out;
        }

        @Override
        public synchronized Paid finish(UUID player, Row row, int bells, int dayCap, Instant since, Instant now) {
            String k = key(player, row.npc(), row.day());
            Row cur = rows.get(k);
            boolean deliver = NpcRequests.DELIVER.equals(cur == null ? null : cur.kind());
            if (cur == null || cur.done() || !(READY.equals(cur.state()) || deliver)) {
                return null;
            }
            if (deliver) {
                String bag = player + ":" + cur.goal();
                int have = items.getOrDefault(bag, 0);
                if (have < 1) {
                    throw new ApiProblem(422, "INSUFFICIENT_ITEM", "가진 수량이 모자라요.", Map.of("itemCode", cur.goal(), "needed", 1, "available", have));
                }
                items.put(bag, have - 1);
            }
            int earned = rows.entrySet().stream().filter(e -> e.getKey().startsWith(player + ":") && e.getValue().done()
                    && !doneAt.getOrDefault(e.getKey(), Instant.EPOCH).isBefore(since)).mapToInt(e -> e.getValue().bells()).sum();
            int pay = Math.min(bells, Math.max(0, dayCap - earned));
            rows.put(k, new Row(cur.id(), cur.npc(), cur.day(), cur.requestId(), cur.kind(), cur.goal(), DONE, pay, cur.askedAt()));
            doneAt.put(k, now);
            coins.merge(player, (long) pay, Long::sum);
            return new Paid(pay, null);
        }

        @Override
        public synchronized void abandon(UUID player, UUID requestId) {
            rows.entrySet().removeIf(e -> e.getKey().startsWith(player + ":")
                    && e.getValue().id().equals(requestId) && !e.getValue().done());
        }

        @Override
        public boolean gifted(UUID player, String npc) {
            return gifts.containsKey(player + ":" + npc);
        }

        @Override
        public boolean gift(UUID player, String npc, String item) {
            return gifts.putIfAbsent(player + ":" + npc, item) == null;
        }
    }
}
