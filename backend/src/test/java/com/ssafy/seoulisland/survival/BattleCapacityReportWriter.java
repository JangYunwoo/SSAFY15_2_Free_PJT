package com.ssafy.seoulisland.survival;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

final class BattleCapacityReportWriter {
    private static final List<String> METRICS = List.of(
        "tickP50Ms", "tickP95Ms", "tickP99Ms", "tickMaxMs", "tickCallsOver50MsRatio",
        "scheduledLagP95Ms", "scheduledLagP99Ms", "minimumSimulationToWallRatio",
        "minimumStateHzPerConnection", "maxStateDeliveryGapMs", "connectionTerminations", "errors",
        "processCpuMs", "deliveredStatePackets", "deliveredBytes", "deliveredBytesPerSecond",
        "deliveredBytesPerRoom", "deliveredBytesPerConnection", "averageStateMessageBytes");

    private final Path root;
    private final Path raw;
    private final Path csv;
    private final Instant startedAt = Instant.now();

    BattleCapacityReportWriter(Path root) throws IOException {
        this.root = root;
        raw = root.resolve("raw");
        csv = raw.resolve("runs.csv");
        if (Files.exists(csv) || Files.exists(root.resolve("README.md")))
            throw new IOException("Refusing to overwrite existing battle capacity results: " + root);
        Files.createDirectories(raw);
        Files.createDirectories(root.resolve("system"));
        Files.createDirectories(root.resolve("profiles"));
        Files.createDirectories(root.resolve("reports"));
        var columns = new ArrayList<>(List.of("recordedAt", "rooms", "seed", "scenario", "passed", "error"));
        columns.addAll(METRICS);
        Files.writeString(csv, String.join(",", columns) + "\n", StandardCharsets.UTF_8);
    }

    synchronized void record(BattleCapacityRampRunner.RunOutcome outcome) {
        try {
            String stem = "rooms-%02d-seed-%d-%s".formatted(
                outcome.spec().rooms(), outcome.spec().seed(), outcome.spec().scenario().name().toLowerCase());
            Instant recordedAt = Instant.now();
            Map<String, Object> document = Map.of(
                "recordedAt", recordedAt.toString(), "spec", outcome.spec(), "passed", outcome.passed(),
                "error", outcome.error() == null ? "" : outcome.error(), "result", outcome.result());
            Files.writeString(raw.resolve(stem + ".json"),
                BattleRealtimeCapacityProbe.JSON.writeValueAsString(document) + "\n", StandardCharsets.UTF_8);

            var row = new ArrayList<String>();
            row.add(recordedAt.toString());
            row.add(String.valueOf(outcome.spec().rooms()));
            row.add(String.valueOf(outcome.spec().seed()));
            row.add(outcome.spec().scenario().name());
            row.add(String.valueOf(outcome.passed()));
            row.add(outcome.error() == null ? "" : outcome.error());
            for (String metric : METRICS) row.add(String.valueOf(outcome.result().getOrDefault(metric, "")));
            Files.writeString(csv, row.stream().map(BattleCapacityReportWriter::csv).reduce((a, b) -> a + "," + b).orElse("") + "\n",
                StandardCharsets.UTF_8, java.nio.file.StandardOpenOption.APPEND);
        } catch (IOException exception) {
            throw new UncheckedIOException("Could not persist battle capacity run", exception);
        }
    }

    void finish(BattleCapacityRampRunner.RampResult result) throws IOException {
        String report = markdown(result);
        Files.writeString(root.resolve("README.md"), report, StandardCharsets.UTF_8);
        Files.writeString(root.resolve("reports/capacity-summary.md"), report, StandardCharsets.UTF_8);
        Files.writeString(root.resolve("environment.md"), environment(), StandardCharsets.UTF_8);
    }

    Path root() { return root; }

    private String markdown(BattleCapacityRampRunner.RampResult result) {
        List<Integer> attempted = result.outcomes().stream().map(o -> o.spec().rooms()).distinct().sorted().toList();
        Integer stableB = largestPassing(result.outcomes(), BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS);
        Integer stableA = largestPassing(result.outcomes(), BattleCapacityRampRunner.Scenario.A_AI_COMBAT);
        Integer failedB = firstFailing(result.outcomes(), BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS);
        var text = new StringBuilder("# Battle capacity profile\n\n")
            .append("- Started: ").append(startedAt).append("\n")
            .append("- Completed: ").append(Instant.now()).append("\n")
            .append("- Largest stable B room count: ").append(value(stableB)).append("\n")
            .append("- First failing B room count: ").append(value(failedB)).append("\n")
            .append("- Largest passing A room count: ").append(value(stableA)).append("\n")
            .append("- Overall first failing room count: ").append(value(result.firstFailingRooms())).append("\n")
            .append("- All planned levels completed: ").append(result.completedAllLevels()).append("\n\n")
            .append("A room count passes only when all three A seeds pass; B follows the same rule.\n\n")
            .append("| Rooms | A passed | B passed |\n|---:|---:|---:|\n");
        for (int rooms : attempted) text.append("| ").append(rooms).append(" | ")
            .append(passed(result.outcomes(), rooms, BattleCapacityRampRunner.Scenario.A_AI_COMBAT)).append("/3 | ")
            .append(passed(result.outcomes(), rooms, BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS)).append("/3 |\n");
        text.append("\nRaw per-run JSON and `raw/runs.csv` are the source of truth. Unmeasured system metrics must remain unreported.\n");
        return text.toString();
    }

    private String environment() {
        return "# Environment\n\n"
            + "- Git commit: `" + gitCommit() + "`\n"
            + "- Java: `" + System.getProperty("java.version") + "`\n"
            + "- OS: `" + System.getProperty("os.name") + " " + System.getProperty("os.version") + "`\n"
            + "- Available processors: " + Runtime.getRuntime().availableProcessors() + "\n"
            + "- JVM max heap bytes: " + Runtime.getRuntime().maxMemory() + "\n";
    }

    private static int passed(List<BattleCapacityRampRunner.RunOutcome> outcomes, int rooms,
                              BattleCapacityRampRunner.Scenario scenario) {
        return (int) outcomes.stream().filter(o -> o.spec().rooms() == rooms && o.spec().scenario() == scenario && o.passed()).count();
    }

    private static Integer largestPassing(List<BattleCapacityRampRunner.RunOutcome> outcomes,
                                          BattleCapacityRampRunner.Scenario scenario) {
        return outcomes.stream().map(o -> o.spec().rooms()).distinct()
            .filter(rooms -> passed(outcomes, rooms, scenario) == 3).max(Comparator.naturalOrder()).orElse(null);
    }

    private static Integer firstFailing(List<BattleCapacityRampRunner.RunOutcome> outcomes,
                                        BattleCapacityRampRunner.Scenario scenario) {
        return outcomes.stream().filter(o -> o.spec().scenario() == scenario && !o.passed())
            .map(o -> o.spec().rooms()).min(Comparator.naturalOrder()).orElse(null);
    }

    private static String value(Integer value) { return value == null ? "not observed" : value.toString(); }

    private static String csv(String value) {
        if (!(value.contains(",") || value.contains("\"") || value.contains("\n") || value.contains("\r"))) return value;
        return "\"" + value.replace("\"", "\"\"") + "\"";
    }

    private static String gitCommit() {
        try {
            Process process = new ProcessBuilder("git", "rev-parse", "HEAD").redirectErrorStream(true).start();
            String value = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8).strip();
            return process.waitFor() == 0 && !value.isBlank() ? value : "unrecorded";
        } catch (Exception ignored) {
            return "unrecorded";
        }
    }
}
