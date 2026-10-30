package com.ssafy.seoulisland.survival;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class BattleCapacityProfileAssetsTest {
    @Test void localWrapperUsesTheInProcessRunnerAndBoundedJfr() throws Exception {
        String wrapper = Files.readString(repositoryFile("scripts/Run-BattleCapacityProfile.ps1"));
        String init = Files.readString(repositoryFile("tools/perf/battle-capacity.init.gradle"));

        assertTrue(wrapper.contains("battleCapacityRamp"));
        assertTrue(wrapper.contains("Refusing to overwrite existing results"));
        assertTrue(init.contains("BattleCapacityRampRunner"));
        assertTrue(init.contains("settings=profile"));
        assertTrue(init.contains("maxsize=1g"));
        assertTrue(init.toLowerCase().contains("never connects to a deployed server"));
    }

    @Test void productionRunbookRequiresApprovalAndProvidesStartDumpStopCommands() throws Exception {
        String runbook = Files.readString(repositoryFile("docs/perf/BATTLE_CAPACITY_PROFILE_RUNBOOK.md"));
        String analysis = Files.readString(repositoryFile("docs/perf/BATTLE_CAPACITY_PROFILE_ANALYSIS_TEMPLATE.md"));

        assertTrue(runbook.contains("운영 실험 실행해"));
        assertTrue(runbook.contains("JFR.start"));
        assertTrue(runbook.contains("JFR.dump"));
        assertTrue(runbook.contains("JFR.stop"));
        assertTrue(runbook.contains("CPU 90%"));
        assertTrue(analysis.contains("CPU 상위 메서드"));
        assertTrue(analysis.contains("할당률"));
        assertTrue(analysis.contains("Lock 대기"));
        assertTrue(analysis.contains("병목 후보"));
    }

    private static Path repositoryFile(String relative) {
        Path fromBackend = Path.of("..", relative).normalize();
        return Files.exists(fromBackend) ? fromBackend : Path.of(relative);
    }
}
