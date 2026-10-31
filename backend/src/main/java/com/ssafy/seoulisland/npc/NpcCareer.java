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

    record Person(String job, double skill, List<Mission> missions) {
    }

    record File(String _about, long startDay, Map<String, Person> people) {
    }

    /** 하루 결과: 놀이 id · 놀이 이름 · 말 · 등수(1~8) · 받은 경험치 */
    record Result(long day, String game, String title, String verb, int rank, int xp) {
        /** "카트 레이싱 3등" */
        String line() {
            return verb + " " + rank + "등";
        }
    }

    /** 누적: 경험치 · 레벨 · 다음 레벨 경험치(최고 레벨이면 null) · 최근 결과(어제부터 3개) */
    record Progress(String code, String job, int xp, int level, Integer next, List<Result> recent) {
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
                List.copyOf(recent));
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
