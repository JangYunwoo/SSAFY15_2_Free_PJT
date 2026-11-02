package com.ssafy.seoulisland.survival;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class BattleCapacityReportWriterTest {
    @TempDir Path temporary;

    @Test void writesPerRunJsonCsvMarkdownAndEnvironment() throws Exception {
        Path output = temporary.resolve("result");
        var writer = new BattleCapacityReportWriter(output);
        var outcomes = new ArrayList<BattleCapacityRampRunner.RunOutcome>();
        for (long seed : BattleCapacityRampRunner.SEEDS) {
            outcomes.add(outcome(1, seed, BattleCapacityRampRunner.Scenario.A_AI_COMBAT, true, null));
            outcomes.add(outcome(1, seed, BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS, true, null));
        }
        outcomes.add(outcome(2, 910, BattleCapacityRampRunner.Scenario.A_AI_COMBAT, true, null));
        outcomes.add(outcome(2, 910, BattleCapacityRampRunner.Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS, false, "delivery, \"lost\""));
        outcomes.forEach(writer::record);

        writer.finish(new BattleCapacityRampRunner.RampResult(List.copyOf(outcomes), 1, 2, false));

        try (var files = Files.list(output.resolve("raw"))) {
            assertEquals(8, files.filter(path -> path.toString().endsWith(".json")).count());
        }
        String csv = Files.readString(output.resolve("raw/runs.csv"));
        assertTrue(csv.startsWith("recordedAt,rooms,seed,scenario,passed,error,tickP50Ms"));
        assertTrue(csv.contains("\"delivery, \"\"lost\"\"\""));
        String readme = Files.readString(output.resolve("README.md"));
        assertTrue(readme.contains("Largest stable B room count: 1"));
        assertTrue(readme.contains("First failing B room count: 2"));
        assertTrue(readme.contains("| 1 | 3/3 | 3/3 |"));
        assertEquals(readme, Files.readString(output.resolve("reports/capacity-summary.md")));
        assertTrue(Files.readString(output.resolve("environment.md")).contains("Git commit:"));
    }

    @Test void refusesToOverwriteAnExistingOfficialResult() throws Exception {
        Path output = temporary.resolve("existing");
        var first = new BattleCapacityReportWriter(output);
        first.finish(new BattleCapacityRampRunner.RampResult(List.of(), null, null, false));

        assertThrows(java.io.IOException.class, () -> new BattleCapacityReportWriter(output));
    }

    private static BattleCapacityRampRunner.RunOutcome outcome(int rooms, long seed,
            BattleCapacityRampRunner.Scenario scenario, boolean passed, String error) {
        return new BattleCapacityRampRunner.RunOutcome(
            new BattleCapacityRampRunner.RunSpec(rooms, seed, scenario), passed,
            Map.of("capacityGatePassed", passed, "tickP50Ms", 12.5, "deliveredBytes", 1000), error);
    }
}
