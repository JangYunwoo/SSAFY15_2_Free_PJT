package com.ssafy.seoulisland.survival;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.lang.management.ManagementFactory;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Principal;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import org.springframework.http.HttpHeaders;
import org.springframework.web.socket.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

public final class BattleRealtimeCapacityProbe {
    static final JsonMapper JSON = new JsonMapper();
    static final long PERIOD = TimeUnit.MILLISECONDS.toNanos(50);

    record Config(int rooms, int warmupSeconds, int measureSeconds, boolean bots, long seed, String layout) {
        Config {
            if (rooms < 1 || rooms > 16 || warmupSeconds < 0 || measureSeconds < 1
                || (long) warmupSeconds + measureSeconds >= 120)
                throw new IllegalArgumentException("rooms 1..16; warmup >=0; measure >=1; total duration <120 seconds required");
            if (!Set.of("mixed", "open", "spread").contains(layout))
                throw new IllegalArgumentException("layout must be mixed, open, or spread");
        }
    }

    record Samples(long[] lag, long[] tick, long[] frame, long calls, long wallNanos) {}

    record ConnectionLayout(int rooms, int participantsPerRoom, int totalConnections,
                            boolean uniqueSessions, boolean uniquePlayers, boolean completeRoomCoverage) {}

    record GateInput(double tickP95Ms, double tickP99Ms, double tickOver50Ratio,
                     double scheduledLagP95Ms, double simulationRatio, double stateHz,
                     double maxStateDeliveryGapMs, long connectionTerminations, long serverErrors) {}

    record GateResult(boolean tickP95Below50Ms, boolean tickP99Below75Ms,
                      boolean tickOver50RatioBelow0_01, boolean scheduledLagP95Below50Ms,
                      boolean simulationRatioAtLeast0_98, boolean stateHzAtLeast9_5,
                      boolean maxStateDeliveryGapBelow200Ms, boolean noConnectionTerminations,
                      boolean noServerErrors) {
        boolean passed() {
            return tickP95Below50Ms && tickP99Below75Ms && tickOver50RatioBelow0_01
                && scheduledLagP95Below50Ms && simulationRatioAtLeast0_98 && stateHzAtLeast9_5
                && maxStateDeliveryGapBelow200Ms && noConnectionTerminations && noServerErrors;
        }

        Map<String, Object> asMap() {
            return BattleMatch.map("tickP95Below50Ms", tickP95Below50Ms, "tickP99Below75Ms", tickP99Below75Ms,
                "tickOver50RatioBelow0_01", tickOver50RatioBelow0_01, "scheduledLagP95Below50Ms", scheduledLagP95Below50Ms,
                "simulationRatioAtLeast0_98", simulationRatioAtLeast0_98, "stateHzAtLeast9_5", stateHzAtLeast9_5,
                "maxStateDeliveryGapBelow200Ms", maxStateDeliveryGapBelow200Ms,
                "noConnectionTerminations", noConnectionTerminations, "noServerErrors", noServerErrors);
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && args[0].equals("--help")) {
            System.out.println("BattleRealtimeCapacityProbe [rooms=8] [warmupSeconds=5] [measureSeconds=20] [bots=false] [seed=910] [layout=mixed]\n"
                + "REALTIME_OUTPUT saves JSON. Real 50ms fixed-rate deadlines and System.currentTimeMillis drive BattleService.tickAt.\n"
                + "Reports failed capacity gates as JSON. Invalid workload, lost sockets, or delivery errors fail the run.\n"
                + "Uses frozen BattleCapacityBenchmark artwork/layout helpers. No DB, physical network, or reconnect capacity is measured.\n"
                + "Wall-clock inputs vary between runs. Do not compare outcome hashes with the fixed-step benchmark.");
            return;
        }
        Config c = new Config(args.length > 0 ? Integer.parseInt(args[0]) : 8,
            args.length > 1 ? Integer.parseInt(args[1]) : 5, args.length > 2 ? Integer.parseInt(args[2]) : 20,
            args.length > 3 && Boolean.parseBoolean(args[3]), args.length > 4 ? Long.parseLong(args[4]) : 910,
            args.length > 5 ? args[5] : "mixed");
        String json = JSON.writeValueAsString(run(c));
        String output = System.getenv("REALTIME_OUTPUT");
        if (output != null) Files.writeString(Path.of(output), json + "\n");
        System.out.println("REALTIME_RESULT " + json);
    }

    static Map<String, Object> run(Config c) throws Exception {
        var service = new BattleService(new BattleStore(null, JSON), JSON);
        var rooms = new ArrayList<BattleMatch>();
        var sockets = new ArrayList<Sink>();
        try {
            long base = System.currentTimeMillis();
            JsonNode artwork = BattleCapacityBenchmark.artwork();
            double[] center = BattleCapacityBenchmark.combatCenter();
            for (int r = 0; r < c.rooms; r++) {
                var room = new BattleMatch(base, new Random(c.seed + r));
                service.rooms.put(room.id, room);
                for (int p = 0; p < (c.bots ? 1 : 8); p++) {
                    UUID id = UUID.nameUUIDFromBytes(("realtime:" + r + ":" + p).getBytes(StandardCharsets.UTF_8));
                    room.join(id, "load-" + p, artwork, null, base);
                    service.membership.put(id, room.id);
                    var sink = new Sink("realtime-" + r + "-" + p, id);
                    sockets.add(sink);
                    service.attach(room.id, new PlayerPrincipal(id, id, "load-" + p), sink);
                }
                if (c.bots) room.addPracticeBots(base);
                room.start(base - 3000);
                room.tick(base);
                room.lastBroadcast = base;
                int index = 0;
                for (var fighter : room.players.values()) {
                    if (c.layout.equals("open") || c.layout.equals("mixed") && index < 2) {
                        fighter.x = center[0] + Math.cos(index * Math.PI / 4) * 8;
                        fighter.z = center[1] + Math.sin(index * Math.PI / 4) * 8;
                    }
                    fighter.hp = 1_000_000;
                    fighter.guns[0] = new BattleMatch.Gun(index++ % 3 == 0 ? "shotgun" : "rifle");
                    fighter.ammo.put(fighter.gun().category, 120);
                }
                rooms.add(room);
            }
            ConnectionLayout connectionLayout = verifyConnectionLayout(service, rooms, sockets, c.bots);
            awaitWelcome(sockets);
            long seq = loop(service, rooms, c.warmupSeconds, 0, null).calls;
            double[] beforeElapsed = rooms.stream().mapToDouble(r -> r.elapsed).toArray();
            long beforeShots = shots(rooms);
            long begin = System.nanoTime();
            for (var sink : sockets) sink.begin(begin, begin + TimeUnit.SECONDS.toNanos(c.measureSeconds));
            var os = (com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
            long cpuBefore = os.getProcessCpuTime();
            Samples samples = loop(service, rooms, c.measureSeconds, seq, begin);
            long end = begin + samples.wallNanos;
            long cpuNanos = os.getProcessCpuTime() - cpuBefore;
            for (var sink : sockets) sink.end(end);
            double seconds = samples.wallNanos / 1e9;
            var perRoom = new ArrayList<Object>();
            double minRatio = Double.POSITIVE_INFINITY;
            for (int i = 0; i < rooms.size(); i++) {
                var room = rooms.get(i);
                require(room.phase.equals("playing") && room.players.size() == 8
                    && room.players.values().stream().allMatch(p -> p.alive && !p.left), "Active workload changed phase or roster");
                long processed = room.players.values().stream().filter(p -> !p.bot).mapToLong(p -> p.processedSeq).min().orElseThrow();
                long submitted = seq + samples.calls;
                require(processed > seq, "No measured inputs were processed");
                double simulated = room.elapsed - beforeElapsed[i], ratio = simulated / seconds;
                minRatio = Math.min(minRatio, ratio);
                perRoom.add(BattleMatch.map("room", i, "simulatedSeconds", simulated, "simulationToWallRatio", ratio,
                    "submittedSequence", submitted, "minimumProcessedSequence", processed,
                    "unprocessedSequenceLag", submitted - processed, "phase", room.phase));
            }
            require(service.rooms.size() == c.rooms && service.connections.size() == sockets.size(), "Room or connection lost");
            long measuredShots = shots(rooms) - beforeShots;
            require(measuredShots > 0, "No measured shots fired");
            var wire = new ArrayList<Object>();
            double minHz = Double.POSITIVE_INFINITY, maxGapMs = 0;
            long packets = 0, bytes = 0, commandsAcked = 0;
            for (var sink : sockets) {
                synchronized (sink) {
                    require(sink.open && sink.errors == 0 && sink.states > 0, "Missing state delivery or socket errors for " + sink.id);
                    JsonNode snapshot = JSON.readTree(sink.lastState).path("room");
                    require(snapshot.path("phase").asText().equals("playing") && snapshot.path("players").size() == 8, "Invalid state payload");
                    long ack = snapshot.path("players").valueStream().filter(p -> p.path("id").asText().equals(sink.player.toString()))
                        .mapToLong(p -> p.path("ack").asLong(-1)).findFirst().orElseThrow();
                    require(ack > seq, "No measured input acknowledgement delivered");
                    commandsAcked += ack - seq;
                    double hz = sink.states / seconds;
                    double gap = Math.max(sink.maxGap, end - sink.lastDelivery) / 1e6;
                    minHz = Math.min(minHz, hz); maxGapMs = Math.max(maxGapMs, gap);
                    packets += sink.states; bytes += sink.bytes;
                    wire.add(BattleMatch.map("session", sink.id, "statePackets", sink.states, "stateHz", hz,
                        "maxStateDeliveryGapMs", gap, "stateBytes", sink.bytes, "lastDeliveredAck", ack));
                }
            }
            double tickP50 = percentile(samples.tick, .50), tickP95 = percentile(samples.tick, .95);
            double tickP99 = percentile(samples.tick, .99), lagP95 = percentile(samples.lag, .95);
            long ticksOver50 = Arrays.stream(samples.tick).filter(v -> v > PERIOD).count();
            double ticksOver50Ratio = (double) ticksOver50 / samples.tick.length;
            long connectionTerminations = sockets.stream().filter(s -> !s.open).count();
            long serverErrors = sockets.stream().mapToLong(s -> s.errors).sum();
            GateResult gates = evaluateGates(new GateInput(tickP95, tickP99, ticksOver50Ratio, lagP95,
                minRatio, minHz, maxGapMs, connectionTerminations, serverErrors));
            return BattleMatch.map("scope", "Real-clock fixed-rate 50ms loop through receive and tickAt with asynchronous memory sockets; no database or physical network",
                "comparison", "Separate real-time test; wall-clock inputs vary; no fixed-step outcome hash comparison",
                "workloadAdjustment", "Harness raises HP and replenishes ammo reserves; production reloads, firing, movement and bots remain active",
                "scenario", c.bots ? "A_AI_COMBAT" : "B_EIGHT_INDEPENDENT_CONNECTIONS",
                "rooms", c.rooms, "humansPerRoom", c.bots ? 1 : 8, "botsPerRoom", c.bots ? 7 : 0,
                "connectionsPerRoom", connectionLayout.participantsPerRoom,
                "independentConnections", connectionLayout.totalConnections,
                "uniqueSessionIds", connectionLayout.uniqueSessions, "uniquePlayerIds", connectionLayout.uniquePlayers,
                "completeRoomConnectionCoverage", connectionLayout.completeRoomCoverage,
                "warmupSeconds", c.warmupSeconds, "measureSeconds", c.measureSeconds, "seed", c.seed, "layout", c.layout,
                "wallMs", samples.wallNanos / 1e6, "deliveryWindowMs", c.measureSeconds * 1000L,
                "scheduledPeriodMs", 50, "expectedScheduledCalls", c.measureSeconds * 20L,
                "expectedCallsForActualWall", (long) (seconds * 20), "actualScheduledCalls", samples.calls,
                "callsMissingFromTarget", Math.max(0, c.measureSeconds * 20L - samples.calls),
                "scheduledLagP95Ms", lagP95, "scheduledLagP99Ms", percentile(samples.lag, .99), "scheduledLagMaxMs", percentile(samples.lag, 1),
                "tickP50Ms", tickP50, "tickP95Ms", tickP95, "tickP99Ms", tickP99, "tickMaxMs", percentile(samples.tick, 1),
                "inputAndTickP95Ms", percentile(samples.frame, .95),
                "tickCallsOver50Ms", ticksOver50, "tickCallsOver50MsRatio", ticksOver50Ratio,
                "scheduledDeadlinesMissedBy50Ms", Arrays.stream(samples.lag).filter(v -> v >= PERIOD).count(),
                "processCpuMs", cpuNanos / 1e6, "processCpuIncludes", "inputs, simulation, serialization and asynchronous memory sink UTF8 conversion",
                "minimumSimulationToWallRatio", minRatio, "minimumStateHzPerConnection", minHz,
                "maxStateDeliveryGapMs", maxGapMs, "deliveredStatePackets", packets, "deliveredBytes", bytes,
                "deliveredBytesPerSecond", bytes / seconds, "deliveredBytesPerRoom", (double) bytes / c.rooms,
                "deliveredBytesPerConnection", (double) bytes / sockets.size(),
                "averageStateMessageBytes", packets == 0 ? 0 : (double) bytes / packets,
                "inputCommands", samples.calls * sockets.size(), "deliveredAckAdvances", commandsAcked, "measuredShots", measuredShots,
                "connectionTerminations", connectionTerminations, "errors", serverErrors, "phaseConsistent", true, "reconnectsExercised", 0,
                "capacityGatePassed", gates.passed(), "gates", gates.asMap(),
                "jvm", System.getProperty("java.version"), "availableProcessors", Runtime.getRuntime().availableProcessors(),
                "heapMaxBytes", Runtime.getRuntime().maxMemory(), "roomResults", perRoom, "connections", wire);
        } finally { service.close(); }
    }

    static Samples loop(BattleService service, List<BattleMatch> rooms, int seconds, long previousSeq, Long requestedBegin) {
        long begin = requestedBegin == null ? System.nanoTime() : requestedBegin;
        long end = begin + TimeUnit.SECONDS.toNanos(seconds), next = begin + PERIOD;
        var lags = new ArrayList<Long>(); var ticks = new ArrayList<Long>(); var frames = new ArrayList<Long>();
        long calls = 0;
        while (next <= end && System.nanoTime() < end) {
            long remaining;
            while ((remaining = next - System.nanoTime()) > 0) LockSupport.parkNanos(remaining);
            long frameStart = System.nanoTime();
            lags.add(Math.max(0, frameStart - next));
            long seq = previousSeq + ++calls;
            for (var room : rooms) {
                var fighters = new ArrayList<>(room.players.values());
                for (int i = 0; i < fighters.size(); i++) {
                    var p = fighters.get(i);
                    p.hp = 1_000_000;
                    p.ammo.put(p.gun().category, 120);
                    if (p.bot) continue;
                    var target = fighters.get(i ^ 1);
                    double dx = target.x - p.x, dz = target.z - p.z;
                    service.receive(p.socket, JSON.valueToTree(BattleMatch.map("t", "input", "seq", seq,
                        "x", seq % 80 < 40 ? .15 : -.15, "z", 0, "yaw", Math.atan2(dx, -dz),
                        "pitch", Math.atan2(BattleLocomotion.eye(target) - BattleLocomotion.eye(p), Math.hypot(dx, dz)), "fire", true)));
                    if (p.gun().magazine == 0 && p.reloadUntil == 0)
                        service.receive(p.socket, JSON.valueToTree(BattleMatch.map("t", "action", "kind", "reload")));
                }
            }
            long tickStart = System.nanoTime();
            service.tickAt(System.currentTimeMillis());
            ticks.add(System.nanoTime() - tickStart);
            frames.add(System.nanoTime() - frameStart);
            next += PERIOD;
        }
        return new Samples(lags.stream().mapToLong(Long::longValue).toArray(), ticks.stream().mapToLong(Long::longValue).toArray(),
            frames.stream().mapToLong(Long::longValue).toArray(), calls, System.nanoTime() - begin);
    }

    static long shots(List<BattleMatch> rooms) { return rooms.stream().flatMap(r -> r.players.values().stream()).mapToLong(p -> p.telemetry.shotsFired).sum(); }
    static ConnectionLayout verifyConnectionLayout(BattleService service, List<BattleMatch> rooms, List<Sink> sockets, boolean bots) {
        int participantsPerRoom = bots ? 1 : 8;
        int expected = rooms.size() * participantsPerRoom;
        Set<String> sessionIds = new HashSet<>();
        Set<UUID> playerIds = new HashSet<>();
        for (var sink : sockets) {
            sessionIds.add(sink.id);
            playerIds.add(sink.player);
            BattleService.Connection connection = service.connections.get(sink.id);
            require(connection != null && connection.player().equals(sink.player)
                && connection.room().players.containsKey(sink.player), "Connection is not attached to its player and room");
        }
        boolean uniqueSessions = sessionIds.size() == expected;
        boolean uniquePlayers = playerIds.size() == expected;
        boolean completeRoomCoverage = rooms.stream().allMatch(room -> service.connections.values().stream()
            .filter(connection -> connection.room() == room).count() == participantsPerRoom);
        require(sockets.size() == expected && service.connections.size() == expected
            && uniqueSessions && uniquePlayers && completeRoomCoverage, "Independent connection layout is incomplete");
        return new ConnectionLayout(rooms.size(), participantsPerRoom, expected,
            uniqueSessions, uniquePlayers, completeRoomCoverage);
    }
    static GateResult evaluateGates(GateInput value) {
        return new GateResult(value.tickP95Ms < 50, value.tickP99Ms < 75, value.tickOver50Ratio < .01,
            value.scheduledLagP95Ms < 50, value.simulationRatio >= .98, value.stateHz >= 9.5,
            value.maxStateDeliveryGapMs < 200, value.connectionTerminations == 0, value.serverErrors == 0);
    }
    static double percentile(long[] values, double p) { require(values.length > 0, "No scheduled calls"); long[] copy = values.clone(); Arrays.sort(copy); return copy[(int) Math.ceil(copy.length * p) - 1] / 1e6; }
    static void require(boolean condition, String message) { if (!condition) throw new IllegalStateException(message); }
    static void awaitWelcome(List<Sink> sockets) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        for (var sink : sockets) while (!sink.welcome) {
            require(sink.open && System.nanoTime() < deadline, "Welcome not delivered");
            LockSupport.parkNanos(100_000);
        }
    }

    static final class Sink implements WebSocketSession {
        final String id; final UUID player;
        volatile boolean open = true, welcome;
        long begin, end = Long.MAX_VALUE, states, bytes, lastDelivery, maxGap, errors;
        String lastState;
        int textLimit = 16 * 1024 * 1024, binaryLimit = 1024;
        Sink(String id, UUID player) { this.id = id; this.player = player; }
        synchronized void begin(long now, long until) { begin = now; end = until; lastDelivery = now; states = bytes = maxGap = 0; }
        synchronized void end(long now) { end = Math.min(end, now); }
        @Override public synchronized void sendMessage(WebSocketMessage<?> message) {
            require(open && message instanceof TextMessage, "Invalid memory socket delivery");
            String text = (String) message.getPayload();
            if (text.startsWith("{\"t\":\"welcome\"")) { welcome = true; return; }
            if (!text.startsWith("{\"t\":\"state\"")) { errors++; return; }
            byte[] utf8 = text.getBytes(StandardCharsets.UTF_8);
            require(utf8.length == message.getPayloadLength(), "Delivered UTF8 byte length mismatch");
            long now = System.nanoTime();
            if (begin == 0 || now < begin || now > end) return;
            maxGap = Math.max(maxGap, now - lastDelivery); lastDelivery = now;
            bytes += utf8.length; lastState = text; states++;
        }
        @Override public String getId() { return id; }
        @Override public URI getUri() { return URI.create("ws://localhost/realtime-probe"); }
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
