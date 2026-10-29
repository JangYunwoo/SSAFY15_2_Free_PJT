package com.ssafy.seoulisland.survival;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.lang.management.ManagementFactory;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Principal;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import java.util.zip.CRC32;
import org.springframework.http.HttpHeaders;
import org.springframework.web.socket.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

public final class BattleCapacityBenchmark {
    static final JsonMapper JSON = new JsonMapper();
    record Config(int rooms, int ticks, boolean bots, int warmup, boolean paced, long seed, String layout) {
        Config(int rooms, int ticks, boolean bots, int warmup, boolean paced, long seed) {
            this(rooms, ticks, bots, warmup, paced, seed, "mixed");
        }
        Config {
            if (rooms < 1 || rooms > 16 || ticks < 1 || warmup < 0 || (long) ticks + warmup >= 9000)
                throw new IllegalArgumentException("rooms must be 1..16; ticks positive; warmup nonnegative; total ticks below 9000");
            if (!Set.of("mixed", "open", "spread").contains(layout)) throw new IllegalArgumentException("layout must be mixed, open, or spread");
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && args[0].equals("--help")) {
            System.out.println("BattleCapacityBenchmark [rooms=8] [ticks=400] [bots=false] [warmup=200]\n"
                + "BENCH_OUTPUT saves JSON; BENCH_PACED=true paces 50ms frames; BENCH_SEED defaults to 910; BENCH_LAYOUT=mixed|open|spread.\n"
                + "Use -Xms256m -Xmx512m -XX:ActiveProcessorCount=1 on both variants.\n"
                + "ActiveProcessorCount selects JVM ergonomics; it is not an OS CPU quota. No DB or network capacity is measured.");
            return;
        }
        Config config = new Config(args.length > 0 ? Integer.parseInt(args[0]) : 8,
            args.length > 1 ? Integer.parseInt(args[1]) : 400,
            args.length > 2 && Boolean.parseBoolean(args[2]),
            args.length > 3 ? Integer.parseInt(args[3]) : 200,
            Boolean.parseBoolean(System.getenv("BENCH_PACED")),
            Long.parseLong(System.getenv().getOrDefault("BENCH_SEED", "910")),
            System.getenv().getOrDefault("BENCH_LAYOUT", "mixed"));
        Map<String, Object> result = run(config);
        String json = JSON.writeValueAsString(result);
        if (System.getenv("BENCH_OUTPUT") != null) Files.writeString(Path.of(System.getenv("BENCH_OUTPUT")), json + "\n");
        System.out.println("BENCH_RESULT " + json);
    }

    static Map<String, Object> run(Config config) throws Exception {
        var store = new BattleStore(null, JSON);
        var service = new BattleService(store, JSON);
        var rooms = new ArrayList<BattleMatch>();
        var sockets = new ArrayList<Sink>();
        long base = System.currentTimeMillis(), start = base + 3000;
        try {
            JsonNode art = artwork();
            for (int roomIndex = 0; roomIndex < config.rooms; roomIndex++) {
                var room = new BattleMatch(base, new Random(config.seed + roomIndex));
                service.rooms.put(room.id, room);
                for (int playerIndex = 0; playerIndex < (config.bots ? 1 : 8); playerIndex++) {
                    UUID id = UUID.nameUUIDFromBytes((roomIndex + ":" + playerIndex).getBytes(StandardCharsets.UTF_8));
                    room.join(id, "load-" + playerIndex, art, null, base);
                    service.membership.put(id, room.id);
                    var sink = new Sink("bench-" + roomIndex + "-" + playerIndex);
                    sockets.add(sink);
                    service.attach(room.id, new PlayerPrincipal(id, id, "load-" + playerIndex), sink);
                }
                if (config.bots) room.addPracticeBots(base);
                room.start(base);
                room.tick(start);
                room.lastBroadcast = start;
                double[] center = combatCenter();
                int index = 0;
                for (var fighter : room.players.values()) {
                    double angle = index * Math.PI / 4;
                    if (config.layout.equals("open") || config.layout.equals("mixed") && index < 2) {
                        fighter.x = center[0] + Math.cos(angle) * 8;
                        fighter.z = center[1] + Math.sin(angle) * 8;
                    }
                    fighter.hp = 1_000_000;
                    fighter.guns[0] = new BattleMatch.Gun(index++ % 3 == 0 ? "shotgun" : "rifle");
                    fighter.ammo.put(fighter.gun().category, 120);
                }
                rooms.add(room);
            }
            await(sockets, 1);
            for (var sink : sockets) {
                JsonNode welcome = JSON.readTree(sink.lastText);
                require(welcome.path("t").asText().equals("welcome"), "Missing welcome");
                require(!welcome.path("room").path("players").get(0).path("art").path("rifle").path("art").path("pixels64").asText().isEmpty(), "Roster artwork missing");
            }
            for (int frame = 1; frame <= config.warmup; frame++) frame(service, rooms, sockets, start, frame, config.paced, null, 0);
            long beforePackets = sockets.stream().mapToLong(s -> s.packets).sum();
            long beforeBytes = sockets.stream().mapToLong(s -> s.bytes).sum();
            long beforePayloadBytes = sockets.stream().mapToLong(s -> s.payloadBytes).sum();
            long beforeShots = rooms.stream().flatMap(r -> r.players.values().stream()).mapToLong(p -> p.telemetry.shotsFired).sum();
            long beforeHits = rooms.stream().flatMap(r -> r.players.values().stream()).mapToLong(p -> p.telemetry.shotsHit).sum();
            double beforeDamage = rooms.stream().flatMap(r -> r.players.values().stream()).mapToDouble(p -> p.damage).sum();
            var thread = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
            require(thread.isThreadAllocatedMemorySupported() && thread.isCurrentThreadCpuTimeSupported(), "JVM measurement counters unavailable");
            thread.setThreadAllocatedMemoryEnabled(true);
            thread.setThreadCpuTimeEnabled(true);
            var os = (com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
            long tid = Thread.currentThread().threadId(), allocation = thread.getThreadAllocatedBytes(tid);
            long mainCpu = thread.getCurrentThreadCpuTime(), processCpu = os.getProcessCpuTime(), gc = gcTime(), collections = gcCount();
            long[][] durations = new long[2][config.ticks];
            long begin = System.nanoTime();
            for (int i = 0; i < config.ticks; i++) frame(service, rooms, sockets, start, config.warmup + i + 1, config.paced, durations, i);
            long wall = System.nanoTime() - begin;
            long allocated = thread.getThreadAllocatedBytes(tid) - allocation;
            long mainCpuNanos = thread.getCurrentThreadCpuTime() - mainCpu, processCpuNanos = os.getProcessCpuTime() - processCpu;
            long gcMillis = gcTime() - gc, gcCollections = gcCount() - collections;
            long expectedStates = ((config.warmup + config.ticks) / 2L - config.warmup / 2L) * sockets.size();
            long packets = sockets.stream().mapToLong(s -> s.packets).sum() - beforePackets;
            long bytes = sockets.stream().mapToLong(s -> s.bytes).sum() - beforeBytes;
            long payloadBytes = sockets.stream().mapToLong(s -> s.payloadBytes).sum() - beforePayloadBytes;
            require(packets == expectedStates, "Expected " + expectedStates + " packets, got " + packets);
            require(bytes == payloadBytes, "UTF8 delivery byte count differs from outbound message payload lengths");
            require(service.rooms.size() == config.rooms && service.connections.size() == sockets.size(), "Room or connection lost");
            var outcomes = new ArrayList<Object>();
            for (var room : rooms) {
                require(room.phase.equals("playing") && room.players.values().stream().allMatch(p -> p.alive && !p.left), "Workload stopped playing");
                require(Math.abs(room.elapsed - (config.warmup + config.ticks) * .05) < 1e-7, "Simulation skipped steps");
                require(room.players.values().stream().filter(p -> !p.bot).allMatch(p -> p.processedSeq == (long) config.warmup + config.ticks), "Input command was not processed");
                var fighters = new ArrayList<Object>();
                for (var p : room.players.values()) fighters.add(BattleMatch.map("bot", p.bot, "x", p.x, "z", p.z, "hp", p.hp,
                    "shots", p.telemetry.shotsFired, "hits", p.telemetry.shotsHit, "damage", p.damage, "magazine", p.gun().magazine, "ack", p.processedSeq));
                outcomes.add(BattleMatch.map("elapsed", room.elapsed, "fighters", fighters, "activeBullets", room.bullets.size(), "loot", room.loot.size()));
            }
            var wire = new ArrayList<Object>();
            for (var sink : sockets) {
                JsonNode snapshot = JSON.readTree(sink.lastText).path("room");
                require(snapshot.path("players").size() == 8, "Invalid wire roster");
                wire.add(BattleMatch.map("session", sink.id, "packetsIncludingSetup", sink.packets, "bytesIncludingSetup", sink.bytes,
                    "rawCrc32", sink.crc.getValue(), "elapsed", snapshot.path("elapsed").asDouble(),
                    "visiblePlayers", snapshot.path("players").valueStream().filter(p -> p.path("visible").asBoolean()).count(),
                    "bullets", snapshot.path("bullets").size(), "audio", snapshot.path("audio").size(), "effects", snapshot.path("effects").size(),
                    "telemetry", snapshot.path("telemetry"), "streamSha256", sink.streamHash(), "semanticSha256", sha(semanticJson(snapshot.toString()))));
            }
            long shots = rooms.stream().flatMap(r -> r.players.values().stream()).mapToLong(p -> p.telemetry.shotsFired).sum();
            long hits = rooms.stream().flatMap(r -> r.players.values().stream()).mapToLong(p -> p.telemetry.shotsHit).sum();
            double damage = rooms.stream().flatMap(r -> r.players.values().stream()).mapToDouble(p -> p.damage).sum();
            require(shots > 0, "No shots fired");
            return BattleMatch.map("scope", "BattleService.tickAt plus real asynchronous outbound drained into in-memory sockets; no DB or network; HP raised and reserves refilled only in harness",
                "rooms", config.rooms, "humansPerRoom", config.bots ? 1 : 8, "botsPerRoom", config.bots ? 7 : 0, "ticks", config.ticks,
                "warmupTicks", config.warmup, "seed", config.seed, "layout", config.layout, "paced", config.paced, "fixedStepMs", 50, "viewHz", 10,
                "jvm", System.getProperty("java.version"), "availableProcessors", Runtime.getRuntime().availableProcessors(),
                "heapMaxBytes", Runtime.getRuntime().maxMemory(), "cpuLimitMethod", "-XX:ActiveProcessorCount=1 controls JVM ergonomics, not an OS quota",
                "tickP50Ms", percentile(durations[0], .50), "tickP95Ms", percentile(durations[0], .95), "tickP99Ms", percentile(durations[0], .99),
                "tickMaxMs", percentile(durations[0], 1), "ticksOver50Ms", Arrays.stream(durations[0]).filter(t -> t > 50_000_000).count(),
                "serviceOnlyP95Ms", percentile(durations[1], .95), "wallMs", wall / 1e6, "processCpuMs", processCpuNanos / 1e6,
                "mainThreadCpuMs", mainCpuNanos / 1e6, "mainThreadAllocatedBytes", allocated, "mainThreadBytesPerTick", allocated / config.ticks,
                "allocationScope", "main thread only; virtual sender allocations excluded; process CPU includes sender and CRC/UTF8 sink",
                "gcPauseMs", gcMillis, "gcCollections", gcCollections, "expectedStatePackets", expectedStates, "deliveredStatePackets", packets,
                "expectedBytesFromPayloadLengths", payloadBytes, "deliveredBytes", bytes, "errors", 0, "shots", shots, "hits", hits, "damage", damage,
                "measuredShots", shots - beforeShots, "measuredHits", hits - beforeHits, "measuredDamage", damage - beforeDamage,
                "elapsed", (config.warmup + config.ticks) * .05, "inputCommands", (long) config.ticks * sockets.size(),
                "streamVerification", Boolean.parseBoolean(System.getenv("BENCH_VERIFY_STREAM")),
                "outcomeSha256", sha(JSON.writeValueAsString(outcomes)), "outcomes", outcomes, "wire", wire);
        } finally { service.close(); }
    }

    static void frame(BattleService service, List<BattleMatch> rooms, List<Sink> sockets, long start, int frame, boolean paced, long[][] durations, int index) {
        long begin = System.nanoTime(), now = start + frame * 50L;
        for (var room : rooms) {
            var fighters = new ArrayList<>(room.players.values());
            for (int i = 0; i < fighters.size(); i++) {
                var p = fighters.get(i);
                p.hp = 1_000_000;
                p.ammo.put(p.gun().category, 120);
                if (!p.bot) {
                    var target = fighters.get(i ^ 1);
                    double dx = target.x - p.x, dz = target.z - p.z;
                    double pitch = Math.atan2(BattleLocomotion.eye(target) - BattleLocomotion.eye(p), Math.hypot(dx, dz));
                    room.input(p.id, frame, frame % 80 < 40 ? .15 : -.15, 0, Math.atan2(dx, -dz), pitch, true, now);
                    if (p.gun().magazine == 0 && p.reloadUntil == 0) room.action(p.id, "reload", -1, null, null, now);
                }
            }
        }
        long tick = System.nanoTime();
        service.tickAt(now);
        long serviceDuration = System.nanoTime() - tick;
        if (frame % 2 == 0) await(sockets, 1 + frame / 2L);
        long complete = System.nanoTime() - tick;
        if (durations != null) { durations[0][index] = complete; durations[1][index] = serviceDuration; }
        if (paced) { long remaining = 50_000_000 - (System.nanoTime() - begin); if (remaining > 0) LockSupport.parkNanos(remaining); }
    }

    static void await(List<Sink> sockets, long target) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        for (var sink : sockets) while (sink.packets < target) {
            require(sink.open, "Socket closed while draining " + sink.id);
            require(System.nanoTime() < deadline, "Outbound did not drain " + sink.id);
            LockSupport.parkNanos(1000);
        }
    }

    static double[] combatCenter() {
        for (int x = -60; x <= 60; x += 12) for (int z = -60; z <= 60; z += 12) {
            boolean valid = true;
            for (int i = 0; i < 8; i++) {
                double a = i * Math.PI / 4, px = x + Math.cos(a) * 8, pz = z + Math.sin(a) * 8;
                if (!BattleRules.walkable(px, pz) || !BattleMatch.visible(px, pz, x, z)) { valid = false; break; }
            }
            if (valid) return new double[] {x, z};
        }
        throw new IllegalStateException("No open combat area");
    }

    static JsonNode artwork() {
        byte[] rgba = new byte[64 * 40 * 4];
        for (int i = 0; i < rgba.length; i += 4) { rgba[i] = (byte) (i % 255); rgba[i + 1] = 80; rgba[i + 2] = (byte) 180; rgba[i + 3] = (byte) 255; }
        var optic = BattleMatch.map("pixelCount", 64 * 40, "runs64", Base64.getEncoder().encodeToString(new byte[] {10, 0, 90, 30, 40, (byte) 255}));
        var compact = BattleMatch.map("pixels64", Base64.getEncoder().encodeToString(rgba), "grip", BattleMatch.map("x", .2, "y", .6),
            "muzzle", BattleMatch.map("x", .9, "y", .4), "scope", BattleMatch.map("enabled", true, "integrated", false, "reticle", optic,
                "body", optic, "anchor", BattleMatch.map("x", .5, "y", .25)));
        var bank = new LinkedHashMap<String, Object>();
        for (String category : List.of("pistol", "rifle", "shotgun")) bank.put(category, BattleMatch.map("revision", 3, "art", compact));
        return JSON.valueToTree(bank);
    }

    static double percentile(long[] values, double p) { long[] copy = values.clone(); Arrays.sort(copy); return copy[Math.max(0, (int) Math.ceil(copy.length * p) - 1)] / 1e6; }
    static long gcTime() { return ManagementFactory.getGarbageCollectorMXBeans().stream().mapToLong(b -> Math.max(0, b.getCollectionTime())).sum(); }
    static long gcCount() { return ManagementFactory.getGarbageCollectorMXBeans().stream().mapToLong(b -> Math.max(0, b.getCollectionCount())).sum(); }
    static String sha(String text) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))); }
    static String semanticJson(String text) {
        return JSON.writeValueAsString(canonical(JSON.readTree(text.replaceAll("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID"))));
    }
    static Object canonical(JsonNode node) {
        if (node.isObject()) {
            var sorted = new TreeMap<String, Object>();
            node.properties().forEach(entry -> sorted.put(entry.getKey(), canonical(entry.getValue())));
            return sorted;
        }
        if (node.isArray()) return node.valueStream().map(BattleCapacityBenchmark::canonical).toList();
        return node;
    }
    static void require(boolean condition, String message) { if (!condition) throw new IllegalStateException(message); }

    static final class Sink implements WebSocketSession {
        final String id;
        final CRC32 crc = new CRC32();
        final MessageDigest stream;
        volatile boolean open = true;
        volatile long packets;
        long bytes, payloadBytes;
        String lastText;
        int textLimit = 16 * 1024 * 1024, binaryLimit = 1024;
        Sink(String id) { this(id, Boolean.parseBoolean(System.getenv("BENCH_VERIFY_STREAM"))); }
        Sink(String id, boolean verifyStream) {
            this.id = id;
            try { stream = verifyStream ? MessageDigest.getInstance("SHA-256") : null; }
            catch (java.security.NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
        }
        String streamHash() { return stream == null ? null : HexFormat.of().formatHex(stream.digest()); }
        @Override public void sendMessage(WebSocketMessage<?> message) {
            require(open && message instanceof TextMessage, "Invalid sink delivery");
            String text = (String) message.getPayload();
            byte[] utf8 = text.getBytes(StandardCharsets.UTF_8);
            if (stream != null && text.startsWith("{\"t\":\"state\",")) {
                byte[] canonical = semanticJson(text).getBytes(StandardCharsets.UTF_8);
                stream.update(java.nio.ByteBuffer.allocate(4).putInt(canonical.length).array());
                stream.update(canonical);
            }
            crc.update(utf8); bytes += utf8.length; payloadBytes += message.getPayloadLength(); lastText = text; packets++;
        }
        @Override public String getId() { return id; }
        @Override public URI getUri() { return URI.create("ws://localhost/benchmark"); }
        @Override public HttpHeaders getHandshakeHeaders() { return HttpHeaders.EMPTY; }
        @Override public Map<String, Object> getAttributes() { return Map.of(); }
        @Override public Principal getPrincipal() { return null; }
        @Override public InetSocketAddress getLocalAddress() { return null; }
        @Override public InetSocketAddress getRemoteAddress() { return null; }
        @Override public String getAcceptedProtocol() { return null; }
        @Override public void setTextMessageSizeLimit(int value) { textLimit = value; }
        @Override public int getTextMessageSizeLimit() { return textLimit; }
        @Override public void setBinaryMessageSizeLimit(int value) { binaryLimit = value; }
        @Override public int getBinaryMessageSizeLimit() { return binaryLimit; }
        @Override public List<WebSocketExtension> getExtensions() { return List.of(); }
        @Override public boolean isOpen() { return open; }
        @Override public void close() { open = false; }
        @Override public void close(CloseStatus status) { open = false; }
    }
}
