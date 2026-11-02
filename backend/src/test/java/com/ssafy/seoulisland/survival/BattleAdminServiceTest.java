package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 5번 추가할 일 A-5: 관리자 목록 · 상세 · 강제 종료 (보상 없음 · 한 번만 · 경쟁 조건). DB 는 mock */
class BattleAdminServiceTest {
    final JsonMapper mapper = new JsonMapper();
    static final UUID ADMIN = UUID.randomUUID();

    static void await(BooleanSupplier condition) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (!condition.getAsBoolean() && System.nanoTime() < deadline) Thread.sleep(2);
        assertThat(condition.getAsBoolean()).isTrue();
    }

    /** 사람 4명 대기실 (참가 코드 · 채팅 있음). 소켓은 붙이지 않는다 */
    BattleMatch lobby(BattleService service, long now) {
        BattleMatch r = new BattleMatch(now, new Random(3));
        r.lobbyMode = "custom"; r.manualStart = true; r.joinCode = "QWERTY"; r.roomName = "운영 확인 방";
        for (int i = 0; i < 4; i++) {
            UUID id = UUID.randomUUID();
            r.join(id, "p" + i, mapper.readTree("{\"secretArt\":1}"), mapper.readTree("{\"secretLook\":1}"), now);
            service.membership.put(id, r.id);
        }
        r.chatMessages.add(BattleMatch.map("text", "비밀채팅", "team", 0));
        service.rooms.put(r.id, r);
        return r;
    }

    record Socket(WebSocketSession raw, BlockingQueue<JsonNode> inbox) {}

    Socket attach(BattleService service, BattleMatch r, UUID player) throws Exception {
        BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession raw = mock(WebSocketSession.class);
        String sid = "s-" + player;
        when(raw.getId()).thenReturn(sid);
        when(raw.isOpen()).thenReturn(true);
        doAnswer(c -> { inbox.add(mapper.readTree(((TextMessage) c.getArgument(0)).getPayload())); return null; }).when(raw).sendMessage(any());
        service.attach(r.id, new PlayerPrincipal(player, player, "p"), raw);
        return new Socket(raw, inbox);
    }

    /** 소켓을 붙이고 준비 · 시작 → 카운트다운 → 경기 중 (DB 시작 저장은 mock) */
    Map<UUID, Socket> playing(BattleService service, BattleMatch r, long now) throws Exception {
        Map<UUID, Socket> sockets = new LinkedHashMap<>();
        for (UUID id : new ArrayList<>(r.players.keySet())) { sockets.put(id, attach(service, r, id)); r.ready(id, true); }
        CompletableFuture<Void> start = service.start(r, now);
        await(() -> { service.tickAt(now); return start.isDone(); });
        service.tickAt(now + 3_000);
        assertThat(r.phase).isEqualTo("playing");
        return sockets;
    }

    @Test
    void 목록_상세_필드와_숨기는_것() throws Exception {
        BattleStore store = mock(BattleStore.class);
        when(store.bank(any())).thenReturn(mapper.readTree("{}"));
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        try {
            BattleMatch waiting = lobby(service, now - 20_000);
            UUID human = UUID.randomUUID();
            service.practice(new PlayerPrincipal(human, human, "연습생"), null);
            List<Map<String, Object>> items = service.adminList(now);
            assertThat(items).hasSize(2);
            Map<String, Object> lobbyRow = items.getFirst();
            assertThat(lobbyRow).containsEntry("id", waiting.id).containsEntry("phase", "waiting").containsEntry("humans", 4).containsEntry("bots", 0)
                    .containsEntry("lobbyMode", "custom").containsEntry("roomName", "운영 확인 방").containsEntry("practice", false)
                    .containsEntry("limitSec", 480.0).containsEntry("resultSaved", false).containsEntry("node", "");
            assertThat((Double) lobbyRow.get("elapsedSec")).isBetween(19.9, 20.1);
            assertThat(lobbyRow.get("adminEnd")).isNull();
            Map<String, Object> practiceRow = items.get(1);
            assertThat(practiceRow).containsEntry("practice", true).containsEntry("humans", 1).containsEntry("bots", 7);

            Map<String, Object> detail = service.adminDetail(waiting.id, now);
            assertThat((List<?>) detail.get("players")).hasSize(4);
            @SuppressWarnings("unchecked") Map<String, Object> p0 = (Map<String, Object>) ((List<?>) detail.get("players")).getFirst();
            assertThat(p0).containsKeys("playerId", "name", "team", "bot", "alive", "left", "connected", "reconnectMs", "hp", "kills", "damage", "placement", "lastInputAgoMs", "ready")
                    .doesNotContainKeys("x", "z", "ammo", "art", "look", "guns");
            String json = mapper.writeValueAsString(List.of(items, detail));
            assertThat(json).doesNotContain("QWERTY").doesNotContain("비밀채팅").doesNotContain("secretArt").doesNotContain("secretLook").doesNotContain("joinCode");

            assertThatThrownBy(() -> service.adminDetail(UUID.randomUUID(), now)).isInstanceOfSatisfying(ApiProblem.class,
                    e -> assertThat(e.code()).isEqualTo("BATTLE_ROOM_NOT_FOUND"));
        } finally {
            service.close();
        }
    }

    @Test
    void 단계와_안전_구역_계산() throws Exception {
        BattleStore store = mock(BattleStore.class);
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        try {
            BattleMatch r = lobby(service, now);
            for (UUID id : r.players.keySet()) { r.attach(id, "s" + id, now); r.ready(id, true); }
            r.start(now);
            assertThat(r.adminSummary(now, "", false)).containsEntry("phase", "countdown").containsEntry("limitSec", 360.0); // 4명 방 scale .75
            r.phase = "playing"; r.scale = 1; r.elapsed = 10;
            Map<String, Object> zone = r.adminZone();
            assertThat(zone).containsEntry("stage", 1).containsEntry("stages", 9).containsEntry("radius", 110.0).containsEntry("nextRadius", 75.0).containsEntry("shrinkInSec", 60.0);
            r.elapsed = 100;
            zone = r.adminZone();
            assertThat(zone).containsEntry("stage", 2).containsEntry("nextRadius", 75.0).containsEntry("shrinkInSec", 0.0);
            assertThat((Double) zone.get("radius")).isBetween(75.0, 110.0);
            r.elapsed = 500;
            assertThat(r.adminZone()).containsEntry("stage", 9).containsEntry("radius", 0.0).containsEntry("shrinkInSec", 0.0);
            r.lastStep = now - 250;
            @SuppressWarnings("unchecked") Map<String, Object> tick = (Map<String, Object>) r.adminSummary(now, "", false).get("tick");
            assertThat(tick).containsEntry("backlogMs", 200L);
            assertThat(r.adminSummary(now, "", false)).containsEntry("elapsedSec", 500.0);
            r.phase = "finished";
            assertThat(r.adminSummary(now, "", false)).containsEntry("phase", "finished");
        } finally {
            service.close();
        }
    }

    @Test
    void 경기_중_강제_종료는_보상_없이_한_번만_그리고_소켓_1000() throws Exception {
        BattleStore store = mock(BattleStore.class);
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        try {
            BattleMatch r = lobby(service, now);
            Map<UUID, Socket> sockets = playing(service, r, now);
            service.tickAt(now + 3_200);

            BattleService.AdminEndResult first = service.adminEnd(r.id, ADMIN, "  버그 신고로 중단  ", "10.0.0.1", "req-1", now + 3_300);
            assertThat(first.ended()).isTrue();
            assertThat(first.alreadyEnded()).isFalse();
            assertThat(first.phaseBefore()).isEqualTo("playing");
            assertThat(first.auditSaved()).isTrue();
            assertThat(r.phase).isEqualTo("finished");
            assertThat(r.endReason).isEqualTo("admin");
            assertThat(r.adminEnd.reason()).isEqualTo("버그 신고로 중단");

            var captor = org.mockito.ArgumentCaptor.forClass(BattleStore.AdminEndRecord.class);
            verify(store, times(1)).adminEnded(captor.capture());
            BattleStore.AdminEndRecord rec = captor.getValue();
            assertThat(rec.auditId()).isEqualTo(first.auditId());
            assertThat(rec.adminPlayerId()).isEqualTo(ADMIN);
            assertThat(rec.hasRow()).isTrue();
            assertThat(rec.requestIp()).isEqualTo("10.0.0.1");
            assertThat(rec.requestId()).isEqualTo("req-1");
            assertThat(rec.payload()).containsEntry("phaseBefore", "playing").containsEntry("humans", 4).containsEntry("bots", 0);

            for (Socket s : sockets.values()) {
                verify(s.raw(), timeout(3_000)).close(new CloseStatus(1000, BattleService.ADMIN_END_CLOSE));
                JsonNode last = null;
                for (JsonNode m : s.inbox()) last = m;
                assertThat(last.path("aborted").asBoolean()).isTrue();
                assertThat(last.path("endReason").asText()).isEqualTo("admin");
                assertThat(last.path("resultSaved").asBoolean()).isFalse();
                assertThat(last.path("room").path("aborted").asBoolean()).isTrue();
            }
            assertThat(service.membership).isEmpty();
            assertThat(service.connections).isEmpty();

            BattleService.AdminEndResult second = service.adminEnd(r.id, UUID.randomUUID(), "다시 누름", null, null, now + 3_400);
            assertThat(second.alreadyEnded()).isTrue();
            assertThat(second.auditId()).isEqualTo(first.auditId());
            assertThat(second.phaseBefore()).isEqualTo("playing");

            for (int i = 0; i < 10; i++) service.tickAt(now + 3_500 + i * 50L);
            verify(store, never()).finishedSnapshot(any());
            verify(store, never()).practiceFinished(any());
            verify(store, times(1)).adminEnded(any());
            assertThat(service.rooms).as("기록이 저장되면 60초 기다리지 않고 바로 정리").doesNotContainKey(r.id);
        } finally {
            service.close();
        }
    }

    @Test
    void 동시에_두_번_누르면_한쪽만_새로_끝낸다() throws Exception {
        BattleStore store = mock(BattleStore.class);
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            BattleMatch r = lobby(service, now);
            playing(service, r, now);
            CountDownLatch go = new CountDownLatch(1);
            Callable<BattleService.AdminEndResult> end = () -> { go.await(); return service.adminEnd(r.id, ADMIN, "동시 요청", null, null, now + 3_300); };
            Future<BattleService.AdminEndResult> a = pool.submit(end), b = pool.submit(end);
            go.countDown();
            List<BattleService.AdminEndResult> both = List.of(a.get(5, TimeUnit.SECONDS), b.get(5, TimeUnit.SECONDS));
            assertThat(both).filteredOn(x -> !x.alreadyEnded()).hasSize(1);
            assertThat(both.get(0).auditId()).isEqualTo(both.get(1).auditId());
            verify(store, times(1)).adminEnded(any());
            for (int i = 0; i < 5; i++) service.tickAt(now + 3_400 + i * 50L);
            verify(store, never()).finishedSnapshot(any());
        } finally {
            pool.shutdownNow();
            service.close();
        }
    }

    @Test
    void 자연_종료가_먼저면_409_결과는_그대로() throws Exception {
        BattleStore store = mock(BattleStore.class);
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        try {
            BattleMatch r = lobby(service, now);
            playing(service, r, now);
            List<UUID> ids = new ArrayList<>(r.players.keySet());
            synchronized (r) { for (int i = 1; i < 4; i++) r.leave(ids.get(i), now + 3_100); }
            assertThat(r.phase).isEqualTo("finished");
            assertThat(r.endReason).isEqualTo("last_standing");
            service.tickAt(now + 3_200);
            verify(store, timeout(3_000).times(1)).finishedSnapshot(any());

            assertThatThrownBy(() -> service.adminEnd(r.id, ADMIN, "늦은 종료", null, null, now + 3_300))
                    .isInstanceOfSatisfying(ApiProblem.class, e -> {
                        assertThat(e.status()).isEqualTo(409);
                        assertThat(e.code()).isEqualTo("BATTLE_ALREADY_FINISHED");
                    });
            assertThat(r.endReason).isEqualTo("last_standing");
            assertThat(r.adminEnd).isNull();
            verify(store, never()).adminEnded(any());
            verify(store, times(1)).finishedSnapshot(any());
        } finally {
            service.close();
        }
    }

    @Test
    void 시작_저장_중_강제_종료는_기존_취소_장치로_aborted() throws Exception {
        BattleStore store = mock(BattleStore.class);
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        CountDownLatch entered = new CountDownLatch(1), release = new CountDownLatch(1);
        doAnswer(c -> { entered.countDown(); release.await(); return null; }).when(store).startedSnapshot(any());
        ExecutorService caller = Executors.newSingleThreadExecutor();
        try {
            BattleMatch r = lobby(service, now);
            for (UUID id : r.players.keySet()) { r.attach(id, "s" + id, now); r.ready(id, true); }
            CompletableFuture<Void> start = service.start(r, now);
            assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
            Future<BattleService.AdminEndResult> ended = caller.submit(() -> service.adminEnd(r.id, ADMIN, "시작 직전 종료", null, null, now + 10));
            await(() -> { synchronized (r) { return r.adminEnd != null; } });
            release.countDown();
            BattleService.AdminEndResult result = ended.get(5, TimeUnit.SECONDS);
            assertThat(result.phaseBefore()).isEqualTo("waiting");
            verify(store, timeout(3_000)).aborted(eq(r.id), anyString());
            verify(store, timeout(3_000)).adminEnded(any());
            for (int i = 0; i < 10; i++) service.tickAt(now + 3_000 + i * 50L);
            await(start::isDone);
            assertThat(r.phase).isEqualTo("finished");
            verify(store, never()).finishedSnapshot(any());
            verify(store, times(1)).adminEnded(any());
        } finally {
            release.countDown();
            caller.shutdownNow();
            service.close();
        }
    }

    @Test
    void 저장_큐가_차면_tick_이_다시_내서_결국_한_번_저장() throws Exception {
        BattleStore store = mock(BattleStore.class);
        BattleService service = new BattleService(store, mapper, 1, 2_000);
        long now = System.currentTimeMillis();
        CountDownLatch release = new CountDownLatch(1);
        AtomicCounter started = new AtomicCounter();
        doAnswer(c -> { started.inc(); release.await(); return null; }).when(store).startedSnapshot(any());
        try {
            // 저장 스레드 하나를 막고(1번째 시작), 큐 1칸을 채운다(2번째 시작)
            BattleMatch busyA = lobby(service, now), busyB = lobby(service, now);
            for (BattleMatch b : List.of(busyA, busyB)) for (UUID id : b.players.keySet()) { b.attach(id, "s" + id, now); b.ready(id, true); }
            service.start(busyA, now);
            await(() -> started.get() == 1);
            service.start(busyB, now);

            BattleMatch target = lobby(service, now);
            BattleService.AdminEndResult result = service.adminEnd(target.id, ADMIN, "큐 가득 확인", null, null, now);
            assertThat(result.ended()).isTrue();
            assertThat(result.auditSaved()).as("거절돼 아직 저장 안 됨").isFalse();
            verify(store, never()).adminEnded(any());

            release.countDown();
            await(() -> { service.tickAt(now + 100); return mockingDetails(store).getInvocations().stream().anyMatch(i -> i.getMethod().getName().equals("adminEnded")); });
            for (int i = 0; i < 10; i++) service.tickAt(now + 200 + i * 50L);
            verify(store, timeout(3_000).times(1)).adminEnded(any());
            verify(store, never()).finishedSnapshot(any());
            assertThat(service.rooms).doesNotContainKey(target.id);
        } finally {
            release.countDown();
            service.close();
        }
    }

    @Test
    void 연습판_강제_종료는_감사_로그만_연습_기록_없음() throws Exception {
        BattleStore store = mock(BattleStore.class);
        when(store.bank(any())).thenReturn(mapper.readTree("{}"));
        BattleService service = new BattleService(store, mapper);
        long now = System.currentTimeMillis();
        try {
            UUID human = UUID.randomUUID();
            service.practice(new PlayerPrincipal(human, human, "연습생"), null);
            UUID id = service.membership.get(human);
            BattleService.AdminEndResult r = service.adminEnd(id, ADMIN, "연습판 정리", null, null, now);
            assertThat(r.alreadyEnded()).isFalse();
            var captor = org.mockito.ArgumentCaptor.forClass(BattleStore.AdminEndRecord.class);
            verify(store).adminEnded(captor.capture());
            assertThat(captor.getValue().hasRow()).isFalse();
            assertThat(captor.getValue().payload()).containsEntry("bots", 7).containsEntry("practice", true);
            for (int i = 0; i < 5; i++) service.tickAt(now + i * 50L);
            verify(store, never()).practiceFinished(any());
            verify(store, never()).finishedSnapshot(any());
        } finally {
            service.close();
        }
    }

    @Test
    void 사유_규칙_2에서_200_코드포인트_제어문자_금지() {
        assertThat(BattleService.requireAdminReason("  ok  ")).isEqualTo("ok");
        assertThat(BattleService.requireAdminReason("😀".repeat(200))).hasSize(400);
        for (String bad : new String[]{null, "", "   ", "a", "가".repeat(201), "😀".repeat(201), "줄\n바꿈", "탭\t문자", "널\u0000"}) {
            assertThatThrownBy(() -> BattleService.requireAdminReason(bad)).as(String.valueOf(bad))
                    .isInstanceOfSatisfying(ApiProblem.class, e -> {
                        assertThat(e.status()).isEqualTo(400);
                        assertThat(e.code()).isEqualTo("ADMIN_REASON_REQUIRED");
                    });
        }
    }

    static final class AtomicCounter {
        private final java.util.concurrent.atomic.AtomicInteger n = new java.util.concurrent.atomic.AtomicInteger();
        void inc() { n.incrementAndGet(); }
        int get() { return n.get(); }
    }
}
