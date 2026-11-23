package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.racing.league.RacingLeagueData.Ref;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.storage.ObjectStorage;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 레이싱 리그 5단계 멀티 방 (실제 HTTP · WebSocket · PostgreSQL): 만들기 · 코드로 참가 · 랭크방 티어 제한 · 차 검사 · 정산 RP 한 번 · 소켓 위치 판정. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingRoomApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RacingRoomService rooms;
    @Autowired ObjectStorage storage;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken, String nickname) {}
    record Res(int status, JsonNode body) {}

    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);

    Res send(String method, String path, Object body, Who who) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) {
            b.header("Cookie", who.cookie());
            if (who.csrfHeader() != null) b.header(who.csrfHeader(), who.csrfToken());
        }
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    static final int UNLOCKED_XP = 250;

    Who join() throws Exception {
        String uid = "r" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        // 레이싱 레벨 잠금(racing-tiers.json unlockLevel)을 넘게: 레벨 6 = 모든 클래스
        db.sql("INSERT INTO racing_xp(player_id, xp) VALUES (?, ?)").params(id, UNLOCKED_XP).update();
        return new Who(id, cookie, c.path("headerName").asString(), c.path("token").asString(), uid);
    }

    void setProfile(Who w, String tier, int rp) {
        db.sql("""
                INSERT INTO racing_profiles(player_id, tier, rp, peak_tier, ranked_games, updated_at) VALUES (?, ?, ?, ?, 1, now())
                ON CONFLICT (player_id) DO UPDATE SET tier=EXCLUDED.tier, rp=EXCLUDED.rp, series=NULL, series_games=0, series_wins=0
                """).params(w.id(), tier, rp, tier).update();
    }

    int rp(Who w) {
        return db.sql("SELECT rp FROM racing_profiles WHERE player_id=?").param(w.id()).query(Integer.class).single();
    }

    Map<String, Object> car(String carId) {
        return Map.of("carId", carId, "carKey", "default", "stats", BALANCED);
    }

    /** 구간 시작점을 이어 기준 구간 × pace 로 laps 랩 (20Hz). [t, slot, x, z, vx, vz] */
    static List<double[]> drive(Ref ref, int slot, long start, double pace, int laps) {
        List<double[]> out = new ArrayList<>();
        double[] from = ref.checkpoints().get(0);
        long t = start;
        out.add(new double[] { t + 1, slot, from[0], from[1], 0, 0 });
        for (int s = 0; s < laps * ref.sectors(); s++) {
            double[] to = ref.checkpoints().get((s + 1) % ref.sectors());
            double dur = ref.sectorMin().get(s % ref.sectors()).doubleValue() * pace;
            int steps = (int) Math.ceil(dur / 0.05);
            for (int k = 1; k <= steps; k++) {
                double f = (double) k / steps;
                out.add(new double[] { t + Math.round(dur * 1000 * f), slot, from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f,
                        (to[0] - from[0]) / dur, (to[1] - from[1]) / dur });
            }
            t += Math.round(dur * 1000);
            from = to;
        }
        return out;
    }

    @Autowired RacingRankService rankService;

    /** 시연(demo-unlock, 기본 켬): 랭크방도 방장이 고른 클래스(F1 포함)로 열고, 다른 랭크 티어 사람도 들어온다. */
    @Test
    void demoRankedRoomOpensAnyClassForEveryone() throws Exception {
        Who host = join(), gold = join();
        setProfile(host, "silver", 500);
        setProfile(gold, "gold", 300);
        Res created = send("POST", "/api/v1/racing/rooms", Map.of("kind", "RANKED", "tier", "diamond", "capacity", 4,
                "carId", "f1-ferrari", "carKey", "default", "stats", BALANCED), host);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        assertThat(created.body().path("tier").asString()).isEqualTo("diamond");
        UUID roomId = UUID.fromString(created.body().path("id").asString());
        Res joined = send("POST", "/api/v1/racing/rooms/" + roomId + "/join", car("f1-ferrari"), gold);
        assertThat(joined.status()).as(joined.body().toString()).isEqualTo(200);
        assertThat(send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, gold).status()).isEqualTo(200);
        assertThat(send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, host).status()).isEqualTo(200);
    }

    /** 시연: 방장(관리자)이 부른 나현 · 현민 · 다영은 아케이드방 · 랭크방 자리에 앉아 출발 인원을 채운다 (2026-11-22 랭크방도). */
    @Test
    void demoCastSeatsInArcadeAndRankedRooms() throws Exception {
        for (String kind : List.of("ARCADE", "RANKED")) {
            Who host = join();
            db.sql("UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM players WHERE id=?)").param(host.id()).update();
            setProfile(host, "silver", 500);
            Res created = send("POST", "/api/v1/racing/rooms", Map.of("kind", kind, "tier", "silver", "capacity", 4, "aiFill", false,
                    "carId", "kart-red", "carKey", "default", "stats", BALANCED), host);
            assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
            String roomId = created.body().path("id").asString();
            // 테스트 DB 엔 나현 계정이 없어 시연 주민은 현민 · 다영 둘 → 랭크방 4명은 사람 한 명 더
            List<String> cast = com.ssafy.seoulisland.demo.DemoCast.members(db).stream().map(m -> m.id().toString()).toList();
            int humans = 1;
            if (kind.equals("RANKED")) {
                Who mate = join();
                setProfile(mate, "silver", 500);
                assertThat(send("POST", "/api/v1/racing/rooms/" + roomId + "/join", car("kart-red"), mate).status()).isEqualTo(200);
                humans = 2;
            }
            Res invited = send("POST", "/api/v1/racing/rooms/" + roomId + "/agents", Map.of("agents", cast), host);
            assertThat(invited.status()).as(kind + " " + invited.body()).isEqualTo(200);
            JsonNode players = invited.body().path("players");
            assertThat(players.size()).isEqualTo(humans + cast.size());
            assertThat(java.util.stream.StreamSupport.stream(players.spliterator(), false).filter(p -> p.path("ai").asBoolean()).count()).isEqualTo(cast.size());
            // 서버 선수도 운전석에 앉을 외형을 싣는다 (다영 = 정해 둔 옷 · 기본 생김새, 현민은 운영 DB 의 그 플레이어 외형이라 테스트 DB 엔 없음)
            JsonNode dayoung = null;
            for (JsonNode p : players) if (p.path("id").asString().equals(com.ssafy.seoulisland.demo.DemoCast.npcId("jongbin").toString())) dayoung = p;
            assertThat(dayoung).isNotNull();
            assertThat(dayoung.path("look").isObject()).as(dayoung.toString()).isTrue();
            assertThat(players.size()).as(kind).isGreaterThanOrEqualTo(invited.body().path("minPlayers").asInt()); // 출발 버튼 조건 (랭크방 4명)
            send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, host);
        }
    }

    /** 멀티 얼굴 · 차: 얼굴 숨기기는 방 보기로 모두에게, 그린 차 몸통은 같은 방 참가자만 · 그린 차일 때만. */
    @Test
    void hideDriverIsSharedAndDrawnBodyNeedsSameRoomAndDrawnCar() throws Exception {
        Who host = join(), guest = join(), outsider = join();
        Res created = send("POST", "/api/v1/racing/rooms", Map.of("kind", "ARCADE", "tier", "silver", "capacity", 4,
                "carId", "kart-red", "carKey", "default", "stats", BALANCED, "hideDriver", true), host);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        String roomId = created.body().path("id").asString();
        assertThat(created.body().path("players").get(0).path("hideDriver").asBoolean()).isTrue();
        Res joined = send("POST", "/api/v1/racing/rooms/" + roomId + "/join", car("kart-red"), guest);
        assertThat(joined.status()).isEqualTo(200);
        JsonNode hostRow = null;
        for (JsonNode p : joined.body().path("players")) if (p.path("id").asString().equals(host.id().toString())) hostRow = p;
        assertThat(hostRow).isNotNull();
        assertThat(hostRow.path("hideDriver").asBoolean()).isTrue();
        assertThat(hostRow.has("look")).isTrue();
        // 그린 차가 아니면 · 방 밖 사람이면 몸통을 주지 않는다
        assertThat(send("GET", "/api/v1/racing/rooms/" + roomId + "/drawn/" + host.id(), null, guest).status()).isEqualTo(409);
        assertThat(send("GET", "/api/v1/racing/rooms/" + roomId + "/drawn/" + host.id(), null, outsider).status()).isEqualTo(409);
        // 그린 차로 바꾼 참가자: 같은 방 사람은 그 몸통을 받는다
        UUID op = UUID.randomUUID(), drawn = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'SEED',?,?,'COMMITTED')")
                .params(op, guest.id(), "seed-" + op, "0".repeat(64)).update();
        db.sql("INSERT INTO drawn_vehicles(id,owner_player_id,name,generator_version,mesh_json,look_json,model_code,business_operation_id) VALUES (?,?,'경주차',1,CAST(? AS jsonb),'{}','open-common',?)")
                .params(drawn, guest.id(), "{\"aspect\":2}", op).update();
        send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, guest);
        Res again = send("POST", "/api/v1/racing/rooms/" + roomId + "/join", Map.of("carId", "kart-red", "carKey", "drawn:" + drawn, "stats", BALANCED), guest);
        assertThat(again.status()).as(again.body().toString()).isEqualTo(200);
        Res body = send("GET", "/api/v1/racing/rooms/" + roomId + "/drawn/" + guest.id(), null, host);
        assertThat(body.status()).as(body.body().toString()).isEqualTo(200);
        assertThat(body.body().path("id").asString()).isEqualTo(drawn.toString());
        assertThat(body.body().path("mesh").path("aspect").asInt()).isEqualTo(2);
        assertThat(body.body().has("name")).isFalse();
        send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, guest);
        send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, host);
    }

    @Test
    void selectedAiVehicleBodyIsVisibleOnlyToSameRoomAndWhileUsable() throws Exception {
        Who host = join(), guest = join(), outsider = join();
        UUID asset = glbVehicle(guest);
        Res created = send("POST", "/api/v1/racing/rooms", Map.of("kind", "ARCADE", "tier", "silver", "capacity", 4,
                "carId", "kart-red", "carKey", "default", "stats", BALANCED), host);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        String roomId = created.body().path("id").asString();
        String path = "/api/v1/racing/rooms/" + roomId + "/asset/" + guest.id();
        assertThat(send("GET", path, null, host).status()).isEqualTo(409);
        Res joined = send("POST", "/api/v1/racing/rooms/" + roomId + "/join",
                Map.of("carId", "kart-red", "carKey", "asset:" + asset, "stats", BALANCED), guest);
        assertThat(joined.status()).as(joined.body().toString()).isEqualTo(200);
        assertThat(send("GET", path, null, outsider).status()).isEqualTo(409);
        assertThat(send("GET", "/api/v1/racing/rooms/" + roomId + "/asset/" + host.id(), null, guest).status()).isEqualTo(409);
        Res body = send("GET", path, null, host);
        assertThat(body.status()).as(body.body().toString()).isEqualTo(200);
        assertThat(body.body().path("id").asString()).isEqualTo(asset.toString());
        assertThat(body.body().path("glbUrl").asString()).contains(".glb");
        assertThat(body.body().path("appearance").path("schemaVersion").asInt()).isEqualTo(1);
        assertThat(body.body().has("storageKey")).isFalse();
        db.sql("UPDATE owned_assets SET lifecycle_status = 'BURNED' WHERE id = ?").param(asset).update();
        assertThat(send("GET", path, null, host).status()).isEqualTo(409);
        send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, guest);
        send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, host);
    }

    private UUID glbVehicle(Who owner) {
        UUID asset = UUID.randomUUID(), file = UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id, asset_type, owner_player_id, lifecycle_status) VALUES (?, 'VEHICLE', ?, 'ACTIVE')")
                .params(asset, owner.id()).update();
        db.sql("INSERT INTO vehicle_instances(owned_asset_id, vehicle_template_id, appearance_kind) SELECT ?, id, 'GLB' FROM vehicle_templates LIMIT 1")
                .param(asset).update();
        db.sql("INSERT INTO uploaded_files(id, uploader_player_id, purpose, storage_key, mime_type, size_bytes, checksum, scan_status, finalized_at) VALUES (?, ?, 'GENERATION_RESULT', ?, 'model/gltf-binary', 100, ?, 'CLEAN', now())")
                .params(file, owner.id(), storage.resultKey(UUID.randomUUID(), file, "glb"), "a".repeat(64)).update();
        db.sql("INSERT INTO asset_files(asset_id, uploaded_file_id, file_role) VALUES (?, ?, 'GLB')")
                .params(asset, file).update();
        return asset;
    }

    @Test
    void rankedRoomTierLockFinishAndRpOnce() throws Exception {
        List<Who> ws = new ArrayList<>();
        for (int i = 0; i < 4; i++) { Who w = join(); setProfile(w, "silver", 500); ws.add(w); }
        Who gold = join();
        setProfile(gold, "gold", 300);

        Res created = send("POST", "/api/v1/racing/rooms", Map.of("kind", "RANKED", "capacity", 6, "carId", "kart-red", "carKey", "default", "stats", BALANCED), ws.get(0));
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        assertThat(created.body().path("tier").asString()).isEqualTo("silver");
        assertThat(created.body().path("laps").asInt()).isEqualTo(3);
        UUID roomId = UUID.fromString(created.body().path("id").asString());
        String code = created.body().path("code").asString();
        assertThat(code).hasSize(6);
        assertThat(send("GET", "/api/v1/racing/rooms?tier=silver", null, ws.get(1)).body().path("items").toString()).contains(code);

        // 다른 티어 차 · 스탯 합계 오류 · 다른 티어 사람은 못 들어옴
        assertThat(send("POST", "/api/v1/racing/rooms/join", Map.of("code", code, "carId", "f1-ferrari", "carKey", "default", "stats", BALANCED), ws.get(1)).status()).isEqualTo(400);
        // 다른 클래스 주행 보조(실버 방에 F1 무보조) → 400
        assertThat(send("POST", "/api/v1/racing/rooms/join", Map.of("code", code, "carId", "kart-red", "carKey", "default", "stats", BALANCED,
                "assistProfile", "F1_RAW"), ws.get(1)).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/racing/rooms/join", Map.of("code", code, "carId", "kart-red", "carKey", "default",
                "stats", Map.of("topSpeed", 60, "acceleration", 60, "cornering", 40, "braking", 40, "control", 40)), ws.get(1)).status()).isEqualTo(400);
        // 정식 시즌(demo-unlock 끔): 다른 티어 사람은 랭크방에 못 들어옴
        rankService.setDemoUnlock(false);
        try {
            Res wrongTier = send("POST", "/api/v1/racing/rooms/" + roomId + "/join", car("kart-red"), gold);
            assertThat(wrongTier.status()).isEqualTo(409);
            assertThat(wrongTier.body().path("code").asString()).isEqualTo("RACING_ROOM_CONFLICT");
        } finally {
            rankService.setDemoUnlock(true);
        }
        assertThat(send("POST", "/api/v1/racing/rooms/join", Map.of("code", "ZZZZZZ", "carId", "kart-red", "carKey", "default", "stats", BALANCED), ws.get(1)).status()).isEqualTo(404);

        for (int i = 1; i < 4; i++) {
            Map<String, Object> body = new java.util.HashMap<>(car("kart-blue"));
            body.put("code", code.toLowerCase());
            Res r = send("POST", "/api/v1/racing/rooms/join", body, ws.get(i));
            assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        }
        // 나갔다 다시 (대기 중) · 다른 방은 못 만듦
        assertThat(send("POST", "/api/v1/racing/rooms", Map.of("kind", "ARCADE", "tier", "silver", "carId", "kart-red", "carKey", "default", "stats", BALANCED), ws.get(3)).status()).isEqualTo(409);
        assertThat(send("POST", "/api/v1/racing/rooms/" + roomId + "/leave", null, ws.get(3)).status()).isEqualTo(200);
        assertThat(send("GET", "/api/v1/racing/rooms/me", null, ws.get(3)).status()).isEqualTo(204);
        assertThat(send("POST", "/api/v1/racing/rooms/" + roomId + "/join", car("kart-red"), ws.get(3)).status()).isEqualTo(200);
        assertThat(send("GET", "/api/v1/racing/rooms/me", null, ws.get(3)).body().path("players").size()).isEqualTo(4);

        // 경주: 서버 시계 대신 정해 둔 시각으로 위치 보고 (DB 정산은 진짜)
        RacingRoomMatch m = rooms.room(roomId);
        long now = System.currentTimeMillis();
        synchronized (m) {
            for (var p : m.players.values()) { p.detachedAt = 0; p.socket = "test"; }
            for (int i = 1; i < 4; i++) m.ready(ws.get(i).id(), true);
            m.start(ws.get(0).id(), now);
            for (Who w : ws) m.loaded(w.id(), now);
            m.tick(m.startAt);
        }
        assertThat(m.phase).isEqualTo("racing");
        double[] pace = { 1.2, 1.05, 1.1, 1.3 };
        List<double[]> all = new ArrayList<>();
        for (int i = 0; i < 4; i++) all.addAll(drive(m.ref, m.players.get(ws.get(i).id()).slot, m.startAt, pace[i], 3));
        all.sort(Comparator.comparingDouble(a -> a[0]));
        int[] seq = new int[8];
        for (double[] r : all) {
            int slot = (int) r[1];
            UUID who = m.grid().get(slot).id;
            assertThat(m.position(who, slot, ++seq[slot], new double[] { r[2], 0, r[3] }, new double[] { 0, 0, 0, 1 }, new double[] { r[4], 0, r[5] }, 0, (long) r[0])).isNull();
            m.tick((long) r[0]);
        }
        assertThat(m.phase).isEqualTo("finished");
        rooms.settle(m);
        long until = System.currentTimeMillis() + 10_000;
        while (m.results.size() < 4 && System.currentTimeMillis() < until) Thread.sleep(50);
        assertThat(m.results).hasSize(4);

        // 4명 방 순위 1..4 → RP (RacingRank.apply 인원 4)
        int[] expectRank = { 3, 1, 2, 4 };
        for (int i = 0; i < 4; i++) {
            Who w = ws.get(i);
            int delta = RacingRank.rpDelta("silver", expectRank[i], 4);
            assertThat(rp(w)).as("player " + i).isEqualTo(500 + delta);
            var row = db.sql("SELECT finish_rank, mode, room_id, ai_count, dnf FROM racing_results WHERE player_id=?").param(w.id())
                    .query((rs, k) -> new Object[] { rs.getInt(1), rs.getString(2), rs.getObject(3, UUID.class), rs.getInt(4), rs.getBoolean(5) }).single();
            assertThat(row[0]).isEqualTo(expectRank[i]);
            assertThat(row[1]).isEqualTo("room_ranked");
            assertThat(row[2]).isEqualTo(roomId);
            assertThat(row[3]).isEqualTo(3);
            assertThat(row[4]).isEqualTo(false);
        }
        assertThat(rp(ws.get(1))).isGreaterThan(500);
        assertThat(rp(ws.get(3))).isLessThan(500);

        // 정산을 다시 돌려도 RP · 기록은 한 번
        synchronized (m) { m.settled = false; }
        rooms.settle(m);
        assertThat(rp(ws.get(1))).isEqualTo(500 + RacingRank.rpDelta("silver", 1, 4));
        assertThat(db.sql("SELECT COUNT(*) FROM racing_results WHERE room_id=?").param(roomId).query(Integer.class).single()).isEqualTo(4);
        // 맵 최고 랩 랭킹에도 방 기록이 오름
        Res board = send("GET", "/api/v1/racing/rankings/maps?tier=silver&mapId=" + m.mapId + "&scope=me", null, ws.get(1));
        assertThat(board.body().path("mine").path("bestLap").isNumber()).isTrue();
    }

    static final class Inbox implements WebSocket.Listener {
        final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        final StringBuilder partial = new StringBuilder();
        @Override public void onOpen(WebSocket socket) { socket.request(1); }
        @Override public CompletionStage<?> onText(WebSocket socket, CharSequence text, boolean last) {
            partial.append(text);
            if (last) { messages.add(partial.toString()); partial.setLength(0); }
            socket.request(1);
            return null;
        }
        JsonNode next(JsonMapper mapper, String type, long seconds, java.util.function.Predicate<JsonNode> ok) throws Exception {
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds);
            while (System.nanoTime() < until) {
                String text = messages.poll(200, TimeUnit.MILLISECONDS);
                if (text == null) continue;
                JsonNode m = mapper.readTree(text);
                if (m.path("t").asString().equals(type) && ok.test(m)) return m;
            }
            throw new AssertionError("no " + type);
        }
    }

    @Test
    void friendlyRoomOverWebSocketWithAiSnapAndStates() throws Exception {
        Who host = join();
        Res bad = send("POST", "/api/v1/racing/rooms", Map.of("kind", "ARCADE", "tier", "gold", "mapId", "random-gold-1", "carId", "gt4-strada-red", "carKey", "default", "stats", BALANCED), host);
        assertThat(bad.status()).isEqualTo(400); // 시드 풀 밖 맵
        Res created = send("POST", "/api/v1/racing/rooms", Map.of("kind", "ARCADE", "tier", "gold", "capacity", 3, "laps", 1, "aiFill", true,
                "carId", "gt4-strada-red", "carKey", "default", "stats", BALANCED), host);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        UUID roomId = UUID.fromString(created.body().path("id").asString());

        Inbox inbox = new Inbox();
        WebSocket ws = http.newWebSocketBuilder().header("Cookie", host.cookie())
                .buildAsync(URI.create("ws://localhost:" + port + "/ws/racing/" + roomId), inbox).get(10, TimeUnit.SECONDS);
        JsonNode welcome = inbox.next(json, "welcome", 5, m -> true);
        assertThat(welcome.path("room").path("kind").asString()).isEqualTo("ARCADE");
        ws.sendText("{\"t\":\"start\"}", true).get();
        JsonNode loading = inbox.next(json, "room", 5, m -> "loading".equals(m.path("room").path("phase").asString()));
        assertThat(loading.path("room").path("players").size()).isEqualTo(3); // 나 + AI 2
        ws.sendText("{\"t\":\"loaded\"}", true).get();
        inbox.next(json, "room", 10, m -> "racing".equals(m.path("room").path("phase").asString()));

        Ref ref = rooms.room(roomId).ref;
        double[] cp = ref.checkpoints().get(0);
        ws.sendText(json.writeValueAsString(Map.of("t", "pos", "slot", 0, "seq", 1, "p", List.of(cp[0], 0.5, cp[1]), "q", List.of(0, 0, 0, 1), "v", List.of(0, 0, 0), "s", 0)), true).get();
        ws.sendText(json.writeValueAsString(Map.of("t", "pos", "slot", 1, "seq", 1, "p", List.of(cp[0] + 3, 0.5, cp[1]), "q", List.of(0, 0, 0, 1), "v", List.of(0, 0, 0), "s", 0)), true).get();
        JsonNode states = inbox.next(json, "s", 5, m -> m.path("cars").size() == 2);
        assertThat(states.path("cars").get(0).size()).isEqualTo(13);
        // 순간이동 → snap (마지막 자리)
        ws.sendText(json.writeValueAsString(Map.of("t", "pos", "slot", 0, "seq", 2, "p", List.of(cp[0] + 800, 0.5, cp[1]), "q", List.of(0, 0, 0, 1), "v", List.of(0, 0, 0), "s", 0)), true).get();
        JsonNode snap = inbox.next(json, "snap", 5, m -> true);
        assertThat(snap.path("p").get(0).asDouble()).isEqualTo(cp[0]);

        ws.sendText("{\"t\":\"leave\"}", true).get();
        long until = System.currentTimeMillis() + 5000;
        while (rooms.membership.containsKey(host.id()) && System.currentTimeMillis() < until) Thread.sleep(50);
        assertThat(rooms.membership).doesNotContainKey(host.id());
    }
}
