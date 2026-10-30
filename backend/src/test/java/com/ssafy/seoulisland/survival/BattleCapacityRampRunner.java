package com.ssafy.seoulisland.survival;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.nio.file.Path;
import java.time.LocalDate;

public final class BattleCapacityRampRunner {
    static final List<Integer> ROOM_LEVELS = List.of(1, 2, 3, 4, 5, 6, 8, 10, 12, 16);
    static final List<Long> SEEDS = List.of(910L, 911L, 912L);

    enum Scenario {
        A_AI_COMBAT(true),
        B_EIGHT_INDEPENDENT_CONNECTIONS(false);

        final boolean bots;
        Scenario(boolean bots) { this.bots = bots; }
    }

    record RunSpec(int rooms, long seed, Scenario scenario) {}
    record RunOutcome(RunSpec spec, boolean passed, Map<String, Object> result, String error) {}
    record RampResult(List<RunOutcome> outcomes, Integer largestPassingRooms, Integer firstFailingRooms,
                      boolean completedAllLevels) {}

    @FunctionalInterface
    interface ProbeExecutor {
        Map<String, Object> run(BattleRealtimeCapacityProbe.Config config) throws Exception;
    }

    private BattleCapacityRampRunner() {}

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && args[0].equals("--help")) {
            System.out.println("BattleCapacityRampRunner [warmupSeconds=10] [measureSeconds=60] [layout=mixed] [outputDirectory]\n"
                + "Runs local in-process probe levels 1,2,3,4,5,6,8,10,12,16. Each level runs A and B with seeds 910,911,912.\n"
                + "Stops before the next room level when any capacity gate fails. It does not connect to a deployed server.\n"
                + "Default output: docs/perf/results/battle/battle-capacity-profile-YYYY-MM-DD");
            return;
        }
        int warmupSeconds = args.length > 0 ? Integer.parseInt(args[0]) : 10;
        int measureSeconds = args.length > 1 ? Integer.parseInt(args[1]) : 60;
        String layout = args.length > 2 ? args[2] : "mixed";
        Path output = Path.of(args.length > 3 ? args[3]
            : "docs/perf/results/battle/battle-capacity-profile-" + LocalDate.now());
        var writer = new BattleCapacityReportWriter(output);
        RampResult result = run(warmupSeconds, measureSeconds, layout, BattleRealtimeCapacityProbe::run,
            outcome -> {
                try {
                    writer.record(outcome);
                    System.out.println("BATTLE_RAMP_RUN " + BattleRealtimeCapacityProbe.JSON.writeValueAsString(outcome));
                } catch (Exception exception) {
                    throw new IllegalStateException("Could not serialize run outcome", exception);
                }
            });
        writer.finish(result);
        System.out.println("BATTLE_RAMP_SUMMARY " + BattleRealtimeCapacityProbe.JSON.writeValueAsString(result));
        System.out.println("BATTLE_RAMP_OUTPUT " + writer.root().toAbsolutePath());
        if (!result.completedAllLevels) System.exit(2);
    }

    static RampResult run(int warmupSeconds, int measureSeconds, String layout, ProbeExecutor executor,
                          java.util.function.Consumer<RunOutcome> observer) {
        new BattleRealtimeCapacityProbe.Config(1, warmupSeconds, measureSeconds, false, SEEDS.get(0), layout);
        var outcomes = new ArrayList<RunOutcome>();
        Integer largestPassingRooms = null;
        Integer firstFailingRooms = null;
        boolean abort = false;
        for (int rooms : ROOM_LEVELS) {
            boolean levelPassed = true;
            for (RunSpec spec : planLevel(rooms)) {
                RunOutcome outcome;
                try {
                    Map<String, Object> value = executor.run(new BattleRealtimeCapacityProbe.Config(
                        rooms, warmupSeconds, measureSeconds, spec.scenario.bots, spec.seed, layout));
                    boolean passed = Boolean.TRUE.equals(value.get("capacityGatePassed"));
                    outcome = new RunOutcome(spec, passed, value, null);
                    levelPassed &= passed;
                } catch (Exception exception) {
                    outcome = new RunOutcome(spec, false, Map.of(), exception.toString());
                    levelPassed = false;
                    abort = true;
                }
                outcomes.add(outcome);
                observer.accept(outcome);
                if (abort) break;
            }
            if (levelPassed) largestPassingRooms = rooms;
            else {
                firstFailingRooms = rooms;
                break;
            }
        }
        return new RampResult(List.copyOf(outcomes), largestPassingRooms, firstFailingRooms,
            firstFailingRooms == null && largestPassingRooms != null
                && largestPassingRooms.equals(ROOM_LEVELS.get(ROOM_LEVELS.size() - 1)));
    }

    static List<RunSpec> planLevel(int rooms) {
        if (!ROOM_LEVELS.contains(rooms)) throw new IllegalArgumentException("Unsupported room level: " + rooms);
        var runs = new ArrayList<RunSpec>();
        for (int index = 0; index < SEEDS.size(); index++) {
            long seed = SEEDS.get(index);
            if (index % 2 == 0) {
                runs.add(new RunSpec(rooms, seed, Scenario.A_AI_COMBAT));
                runs.add(new RunSpec(rooms, seed, Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS));
            } else {
                runs.add(new RunSpec(rooms, seed, Scenario.B_EIGHT_INDEPENDENT_CONNECTIONS));
                runs.add(new RunSpec(rooms, seed, Scenario.A_AI_COMBAT));
            }
        }
        return List.copyOf(runs);
    }
}
