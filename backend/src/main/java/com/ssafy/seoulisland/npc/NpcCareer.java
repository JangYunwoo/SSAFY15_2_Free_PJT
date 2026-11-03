package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.xp.GameMastery;

/**
 * 6인방 경험치 · 레벨 · 미션 (4번 작업 4단계, {@code resources/npc/careers.json}).
 * <ul>
 *   <li>섬 하루마다 씨앗 난수 {@code (code, 섬 날짜)} 로 그날 미션(기존 미니 놀이) 하나와 등수 1~8 을 정한다 —
 *       {@link NpcPlan} 처럼 DB 없이 결정적 (서버를 다시 켜도 같음). 비중이 큰 놀이 · 바탕 실력 · 오후 기운이 좋을수록 등수가 높다</li>
 *   <li>누적 경험치 = {@code startDay} 부터 어제까지 결과의 합. 메모리에 (마지막 날짜, 합) 만 두고 섬 날짜가 바뀌면 그만큼 더한다</li>
 *   <li>레벨은 {@link GameMastery#level(int)} 곡선을 보여주기용으로만 쓴다. 플레이어 경험치 · 랭킹 · 지갑에는 아무것도 쓰지 않는다
 *       (이 클래스는 저장소 · 서비스에 기대지 않는 순수 계산)</li>
 * </ul>
 */
final class NpcCareer {

    record Mission(String game, double weight, String verb) {
    }

    /** 모으는 집 (주민 전용, 유저 매물 · 시세와 무관) */
    record Home(String name, int price) {
    }

    /**
     * 인생 목표 · 메인 퀘스트 (설계 ai-npc-world 8-1, S5). 하루 미션 결과로 쌓인다 — 목표 놀이({@code games})를 한 날은 등수만큼(1등 8 ~ 8등 1),
     * 다른 놀이를 한 날은 1. {@code points} 가 모이면 이룸. 보여 주는 수 = target × 진행 비율 (예: 닭 37마리 / 100).
     * stages 는 진행 0 · 25 · 50 · 75% 부터 하는 단계 이름 (4개). DB · AI 없이 계산 — AI 가 꺼져도 주민은 자기 퀘스트를 한다
     */
    record Goal(String title, String unit, int target, int points, List<String> games, List<String> stages) {
    }

    /** living: 섬 하루 생활비 · home: 모으는 집 (npc-play-friends 4) · goal: 인생 목표 (없으면 null) */
    record Person(String job, double skill, int living, Home home, List<Mission> missions, Goal goal) {
    }

    /** 목표 진행 (어제까지): points 모은 점수 · count 보여 주는 수 · stage 지금 단계 번호(0~3, 이루면 4) · doneDay 이룬 섬 날짜 */
    record Quest(Goal goal, int points, int count, int stage, Long doneDay) {
        boolean done() {
            return doneDay != null;
        }

        int percent() {
            return done() ? 100 : (int) Math.min(99, Math.floor(points * 100.0 / Math.max(1, goal.points())));
        }

        /** 지금 하는 단계 이름 (이뤘으면 마지막 단계) */
        String stageTitle() {
            return goal.stages().get(Math.min(goal.stages().size() - 1, stage));
        }

        /** 상황 줄: "인생 목표: 닭 100마리 농장 — 지금 37마리 / 100마리, 병아리 들이기 중" · 이룬 뒤엔 "인생 목표 … 를 이뤘음" */
        String line() {
            if (done()) {
                return "인생 목표 \"" + goal.title() + "\" 를 이뤘음 (뿌듯해함)";
            }
            return "인생 목표: " + goal.title() + " — 지금 " + count + goal.unit() + " / " + goal.target() + goal.unit() + ", "
                    + stageTitle() + " 중";
        }

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("title", goal.title());
            m.put("unit", goal.unit());
            m.put("target", goal.target());
            m.put("count", count);
            m.put("percent", percent());
            m.put("stage", stage);
            m.put("stageTitle", stageTitle());
            m.put("stages", goal.stages());
            m.put("done", done());
            return m;
        }
    }

    /**
     * 주민 돈 · 집 · 장 (npc-play-friends 4). 하루 결과 등수로 번 돈 − 생활비를 모은다 (0 밑으로는 안 내려감).
     * 모은 돈이 집값이 된 첫날 그 집을 산다(boughtDay) — 산 뒤엔 집들이 장. DB · 플레이어 지갑을 안 쓰는 계산값
     *
     * @param saved     어제까지 모은 돈 (산 뒤엔 집값을 뺀 남은 돈)
     * @param boughtDay 집을 산 섬 날짜 (아직이면 null)
     * @param chapter   1 섬 적응 · 2 일 자리 잡기 · 3 내 집 마련 · 4 집들이
     */
    record Life(int saved, Home home, Long boughtDay, int chapter) {
        static final List<String> CHAPTERS = List.of("섬 적응", "일 자리 잡기", "내 집 마련", "집들이");

        boolean owned() {
            return boughtDay != null;
        }

        /** 집까지 모은 비율 (산 뒤엔 100) */
        int percent() {
            return owned() ? 100 : (int) Math.min(99, Math.floor(saved * 100.0 / Math.max(1, home.price())));
        }

        String chapterTitle() {
            return CHAPTERS.get(chapter - 1);
        }

        /** 상황 줄: "요즘: 3장 내 집 마련 · 홍대 옥탑방 사려고 모으는 중 (64%)" · "어제 홍대 옥탑방 계약했음" */
        String line(long today) {
            if (owned()) {
                return boughtDay == today - 1 ? "어제 드디어 " + home.name() + " 계약했음 (집들이 준비 중)" : home.name() + "에 살고 있음 (집 꾸미는 중)";
            }
            return "요즘: " + home.name() + " 사려고 돈 모으는 중 (" + percent() + "%)";
        }

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("saved", saved);
            m.put("home", home.name());
            m.put("price", home.price());
            m.put("percent", percent());
            m.put("owned", owned());
            m.put("chapter", chapter);
            m.put("chapterTitle", chapterTitle());
            return m;
        }
    }

    /** 등수별 하루 번 돈 (1등 120 ~ 8등 30) */
    static final int[] PAY = {120, 100, 85, 70, 60, 50, 40, 30};
    /** 이만큼 모으면 "내 집 마련" 장 */
    static final double SAVING_CHAPTER = 0.3;
    /** 이 레벨부터 "일 자리 잡기" 장 */
    static final int SETTLED_LEVEL = 3;

    record File(String _about, long startDay, Map<String, Person> people) {
    }

    /** 하루 결과: 놀이 id · 놀이 이름 · 말 · 등수(1~8) · 받은 경험치 */
    record Result(long day, String game, String title, String verb, int rank, int xp) {
        /** "카트 레이싱 3등" */
        String line() {
            return verb + " " + rank + "등";
        }
    }

    /** 누적: 경험치 · 레벨 · 다음 레벨 경험치(최고 레벨이면 null) · 최근 결과(어제부터 3개) · 집 · 인생 목표(없으면 null) */
    record Progress(String code, String job, int xp, int level, Integer next, List<Result> recent, Life life, Quest quest) {
        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", code);
            m.put("job", job);
            m.put("level", level);
            m.put("xp", xp);
            m.put("next", next);
            m.put("recent", recent.stream().map(r -> {
                Map<String, Object> x = new LinkedHashMap<>();
                x.put("day", r.day());
                x.put("game", r.game());
                x.put("title", r.title());
                x.put("verb", r.verb());
                x.put("rank", r.rank());
                x.put("xp", r.xp());
                x.put("line", r.line());
                return x;
            }).toList());
            m.put("life", life == null ? null : life.toMap());
            m.put("quest", quest == null ? null : quest.toMap());
            return m;
        }
    }

    static final int RANKS = 8;
    static final int RECENT = 3;
    /** 오후 기운으로 실력을 정하는 섬 시각 */
    static final double PLAY_HOUR = 16;

    private static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
    static final File DATA = read();
    /** code → [마지막으로 더한 날짜, 합] */
    private static final Map<String, long[]> SUMS = new ConcurrentHashMap<>();
    /** code → [마지막으로 더한 날짜, 모은 돈, 산 날짜(없으면 -1)] */
    private static final Map<String, long[]> WALLETS = new ConcurrentHashMap<>();
    /** code → [마지막으로 더한 날짜, 목표 점수, 이룬 날짜(없으면 -1)] */
    private static final Map<String, long[]> QUESTS = new ConcurrentHashMap<>();

    private NpcCareer() {
    }

    private static File read() {
        try (InputStream in = NpcCareer.class.getResourceAsStream("/npc/careers.json")) {
            if (in == null) {
                throw new IllegalStateException("없음: /npc/careers.json");
            }
            File f = JSON.readValue(in, File.class);
            f.people().forEach((code, p) -> p.missions().forEach(m -> {
                if (GameCatalog.all().get(m.game()) == null) {
                    throw new IllegalStateException("careers.json 의 모르는 놀이: " + code + " " + m.game());
                }
            }));
            f.people().forEach((code, p) -> {
                Goal g = p.goal();
                if (g != null && (g.title() == null || g.unit() == null || g.target() <= 0 || g.points() <= 0 || g.stages() == null
                        || g.stages().size() != 4 || g.games() == null || g.games().isEmpty()
                        || !g.games().stream().allMatch(x -> p.missions().stream().anyMatch(m -> m.game().equals(x))))) {
                    throw new IllegalStateException("careers.json 인생 목표 칸이 틀림 (단계 4개 · 목표 놀이는 미션 중에서): " + code);
                }
            });
            return f;
        } catch (IOException e) {
            throw new IllegalStateException("npc/careers.json 을 읽지 못함", e);
        }
    }

    static boolean has(String code) {
        return code != null && DATA.people().containsKey(code);
    }

    /** 그 주민 · 섬 날짜의 미션 결과 (6인방이 아니면 null) */
    static Result day(String code, long day) {
        Person p = DATA.people().get(code);
        if (p == null) {
            return null;
        }
        double sum = p.missions().stream().mapToDouble(Mission::weight).sum();
        double r = NpcState.seeded(code, "career", String.valueOf(day), "game") * sum;
        Mission pick = p.missions().getLast();
        for (Mission m : p.missions()) {
            r -= m.weight();
            if (r < 0) {
                pick = m;
                break;
            }
        }
        double best = p.missions().stream().mapToDouble(Mission::weight).max().orElse(1);
        double energy = NpcState.energy(NpcPeople.of(code), PLAY_HOUR);
        double ability = 0.5 * p.skill() + 0.25 * (pick.weight() / best) + 0.25 * energy;
        double luck = NpcState.seeded(code, "career", String.valueOf(day), "rank");
        double score = 0.55 * luck + 0.45 * ability;
        int rank = Math.max(1, Math.min(RANKS, RANKS - (int) Math.floor(score * RANKS)));
        int xp = RANKS + 1 - rank; // 1등 8 ~ 8등 1
        return new Result(day, pick.game(), GameCatalog.all().get(pick.game()).title(), pick.verb(), rank, xp);
    }

    /** 어제까지 누적 (today 는 오늘 섬 날짜, 오늘 결과는 아직 안 셈) */
    static Progress progress(String code, long today) {
        Person p = DATA.people().get(code);
        if (p == null) {
            return null;
        }
        int xp = (int) Math.min(Integer.MAX_VALUE, total(code, today - 1));
        int level = GameMastery.level(xp);
        List<Result> recent = new ArrayList<>(RECENT);
        for (long d = today - 1; d >= DATA.startDay() && recent.size() < RECENT; d--) {
            recent.add(day(code, d));
        }
        return new Progress(code, p.job(), xp, level, level >= GameMastery.MAX_LEVEL ? null : GameMastery.xpForLevel(level + 1),
                List.copyOf(recent), life(code, today, level), quest(code, today));
    }

    /** 어제까지의 인생 목표 진행 (목표가 없으면 null) */
    static Quest quest(String code, long today) {
        Person p = DATA.people().get(code);
        if (p == null || p.goal() == null) {
            return null;
        }
        Goal g = p.goal();
        long[] q = questSum(code, today - 1);
        Long done = q[2] < 0 ? null : q[2];
        int points = (int) Math.min(g.points(), q[1]);
        int count = done != null ? g.target() : (int) Math.min(g.target() - 1, Math.floor(g.target() * (double) points / g.points()));
        int stage = done != null ? 4 : Math.min(3, points * 4 / g.points());
        return new Quest(g, points, count, stage, done);
    }

    /** 그날 목표 점수: 목표 놀이를 한 날은 등수만큼 (1등 8 ~ 8등 1), 아니면 1 */
    static int gain(String code, long day) {
        Result r = day(code, day);
        Goal g = DATA.people().get(code).goal();
        return g.games().contains(r.game()) ? RANKS + 1 - r.rank() : 1;
    }

    /** startDay ~ last 목표 점수 합 · 이룬 날 [last, 점수, 이룬 날 | -1] ({@link #total} 과 같은 캐시) */
    static long[] questSum(String code, long last) {
        long start = DATA.startDay();
        if (last < start) {
            return new long[] {last, 0, -1};
        }
        long[] cached = QUESTS.get(code);
        long from = start, acc = 0, done = -1;
        if (cached != null && cached[0] <= last) {
            if (cached[0] == last) {
                return cached.clone();
            }
            from = cached[0] + 1;
            acc = cached[1];
            done = cached[2];
        }
        int need = DATA.people().get(code).goal().points();
        for (long d = from; d <= last; d++) {
            if (done < 0) {
                acc += gain(code, d);
                if (acc >= need) {
                    done = d;
                }
            }
        }
        long[] out = {last, acc, done};
        QUESTS.put(code, out.clone());
        return out;
    }

    /** 어제까지의 돈 · 집 · 장 (6인방이 아니면 null) */
    static Life life(String code, long today, int level) {
        Person p = DATA.people().get(code);
        if (p == null || p.home() == null) {
            return null;
        }
        long[] w = wallet(code, today - 1);
        Long bought = w[2] < 0 ? null : w[2];
        int saved = (int) Math.min(Integer.MAX_VALUE, w[1]);
        int chapter = bought != null ? 4 : saved >= p.home().price() * SAVING_CHAPTER ? 3 : level >= SETTLED_LEVEL ? 2 : 1;
        return new Life(saved, p.home(), bought, chapter);
    }

    /** 그날 번 돈 − 생활비 (모자라면 음수) */
    static int net(String code, long day) {
        Result r = day(code, day);
        return PAY[r.rank() - 1] - DATA.people().get(code).living();
    }

    /** startDay ~ last 를 하루씩 모은다: [last, 모은 돈, 산 날짜 | -1]. 앞으로만 늘면 이어서, 뒤로 가면 처음부터 ({@link #total} 과 같은 캐시) */
    static long[] wallet(String code, long last) {
        long start = DATA.startDay();
        if (last < start) {
            return new long[] {last, 0, -1};
        }
        long[] cached = WALLETS.get(code);
        long from = start, saved = 0, bought = -1;
        if (cached != null && cached[0] <= last) {
            if (cached[0] == last) {
                return cached.clone();
            }
            from = cached[0] + 1;
            saved = cached[1];
            bought = cached[2];
        }
        int price = DATA.people().get(code).home().price();
        for (long d = from; d <= last; d++) {
            saved = Math.max(0, saved + net(code, d));
            if (bought < 0 && saved >= price) {
                bought = d;
                saved -= price; // 집값을 치르고 남은 돈으로 꾸미기
            }
        }
        long[] out = {last, saved, bought};
        WALLETS.put(code, out.clone());
        return out;
    }

    /** 어제 결과 (상황 줄 · 노트용), 세기 시작 전이면 null */
    static Result yesterday(String code, long today) {
        return has(code) && today - 1 >= DATA.startDay() ? day(code, today - 1) : null;
    }

    /** startDay ~ last 결과 합. 앞으로만 늘면 이어서 더하고, 뒤로 가면(테스트 · 시계) 처음부터 */
    static long total(String code, long last) {
        long start = DATA.startDay();
        if (last < start) {
            return 0;
        }
        long[] cached = SUMS.get(code);
        long from = start, acc = 0;
        if (cached != null && cached[0] <= last) {
            if (cached[0] == last) {
                return cached[1];
            }
            from = cached[0] + 1;
            acc = cached[1];
        }
        for (long d = from; d <= last; d++) {
            acc += day(code, d).xp();
        }
        SUMS.put(code, new long[] {last, acc});
        return acc;
    }
}
