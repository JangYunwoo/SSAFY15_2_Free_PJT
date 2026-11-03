package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * 하루 계획표 (설계 5-3 · 5-4, D1): 주민마다 섬 날짜마다 "언제 어디서 무엇을" 을 서버가 한 번 뽑는다.
 * <ul>
 *   <li>칸(시간표 {@link NpcPeople.Slot}) 안에서 작은 행동({@code npc/activities.json})을 차례로 뽑는다:
 *       점수 = base × Π(1 + 축값 × 가중치) × 조건(기운 · 하루 한 번) × 반복 벌점(방금 한 행동 0.3),
 *       씨앗 난수 {@code (주민, 섬 날짜, 칸 번호, 몇 번째)} 로 점수 비례 추첨 → 같은 (주민, 날짜) 는 늘 같은 계획표 (서버를 다시 켜도)</li>
 *   <li>주민끼리 (5-7): 행동에 {@code meet} 이 있으면 상대 주민 계획표의 같은 시각에 {@code as} 행동을 같은 자리로 끼워 넣는다 (상대가 자는 칸이면 안 만남)</li>
 *   <li>화면은 이 계획표를 받아 지점({@code at}) 사이 경로만 만든다 — 추첨은 여기 한 곳 (Java · JS 두 벌 없음, 5-4)</li>
 * </ul>
 * 시각은 그 날의 섬 분 (0~1440). {@code from} 은 앞 행동의 자리 (하루 첫 행동은 어제 마지막 행동 자리) — 화면이 그 사이를 걷는다.
 */
final class NpcPlan {

    /** 다른 주민과 만남 (설계 5-7): with 주민의 계획표에 as 행동을 끼움 · talk [[주민 code, 말]…] 근처 화면에 말풍선 */
    record Meet(String with, String as, List<List<String>> talk) {
    }

    /** 작은 행동 (설계 5-2) */
    record Activity(String id, String at, int minutes, String anim, String about, Map<String, Double> weight,
            Map<String, String> needs, String mutter, Boolean once, Double joy, Meet meet) {
        double base() {
            return weight == null ? 1 : weight.getOrDefault("base", 1.0);
        }

        boolean onceADay() {
            return Boolean.TRUE.equals(once);
        }
    }

    /**
     * 계획표 한 줄.
     *
     * @param slot  시간표 칸 이름 · doing 은 그 칸의 하는 일 (대답 태그)
     * @param start 그 날의 섬 분 (이상)
     * @param end   그 날의 섬 분 (미만, 마지막은 1440)
     * @param from  앞 행동의 자리 (여기서 at 으로 걸어감)
     * @param meet  만나는 상대 주민 code (없으면 null)
     */
    record Entry(String id, String at, String from, String anim, int start, int end, String slot, String doing, String about,
            String mutter, String meet, List<List<String>> talk) {
        Entry from(String f) {
            return new Entry(id, at, f, anim, start, end, slot, doing, about, mutter, meet, talk);
        }

        Entry span(int s, int e) {
            return new Entry(id, at, from, anim, s, e, slot, doing, about, mutter, meet, talk);
        }

        boolean covers(int minute) {
            return minute >= start && minute < end;
        }
    }

    /** 반복 벌점 · 칸 끝에 남는 짧은 꼬리는 앞 행동에 붙임 (섬 분) */
    static final double REPEAT = 0.3;
    static final int TAIL = 15;
    static final double DAY = NpcState.DAY;

    private static final JsonMapper JSON = JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
    static final Map<String, Activity> ACTIVITIES = read();
    private static final Map<String, List<Entry>> CACHE = new ConcurrentHashMap<>();
    /**
     * AI 가 고른 다음 행동 (설계 ai-npc-world 8-2, S7): "주민:날짜:시작 분" → 행동 id. 계획표 한 줄의 행동만 바꾼다 (시각 · 칸은 그대로).
     * 서버 메모리 (백엔드 한 대 전제) — 다시 켜면 알고리즘 계획표로 돌아간다. AI 가 꺼져 있으면 아무것도 안 들어가 계획표 그대로
     */
    private static final Map<String, String> OVERRIDES = new ConcurrentHashMap<>();
    /** 지난 날짜 덮어쓰기는 이만큼만 남긴다 */
    static final int OVERRIDE_DAYS = 2;

    /** AI 가 고른 행동으로 그 줄을 바꾼다. 계획표 캐시(그날 · 다음 날 — 다음 날 첫 줄의 from 이 바뀔 수 있음)를 비운다 */
    static void override(String code, long day, int start, String activityId) {
        activity(activityId); // 모르는 행동이면 여기서 막힌다
        OVERRIDES.keySet().removeIf(k -> Long.parseLong(k.split(":")[1]) < day - OVERRIDE_DAYS);
        OVERRIDES.put(code + ":" + day + ":" + start, activityId);
        CACHE.remove(code + ":" + day);
        CACHE.remove(code + ":" + (day + 1));
    }

    /** 그 줄을 AI 가 바꿨나 */
    static boolean overridden(String code, long day, int start) {
        return OVERRIDES.containsKey(code + ":" + day + ":" + start);
    }

    /** 시험용: 덮어쓰기를 모두 지운다 */
    static void clearOverrides() {
        OVERRIDES.clear();
        CACHE.clear();
    }

    /** 같은 날 · 겹치는 시각에 다른 주민이 AI 로 고른 같은 행동 수 (모두가 같은 일을 하지 않게) */
    static long crowd(String code, long day, int start, int end, String activityId) {
        long n = 0;
        for (var e : OVERRIDES.entrySet()) {
            String[] k = e.getKey().split(":");
            if (k[0].equals(code) || Long.parseLong(k[1]) != day || !e.getValue().equals(activityId)) {
                continue;
            }
            Entry other = of(k[0], day).stream().filter(x -> x.start() == Integer.parseInt(k[2])).findFirst().orElse(null);
            if (other != null && other.start() < end && start < other.end()) {
                n++;
            }
        }
        return n;
    }

    /** AI 가 고른 행동을 그 날 줄에 입힌다 (만남 줄은 그대로) */
    private static List<Entry> withOverrides(String code, long day, List<Entry> list) {
        if (OVERRIDES.isEmpty()) {
            return list;
        }
        List<Entry> out = new ArrayList<>(list.size());
        for (Entry e : list) {
            String id = e.meet() == null ? OVERRIDES.get(code + ":" + day + ":" + e.start()) : null;
            if (id == null) {
                out.add(e);
                continue;
            }
            Activity a = activity(id);
            out.add(new Entry(a.id(), a.at(), e.from(), a.anim(), e.start(), e.end(), e.slot(), e.doing(), a.about(), a.mutter(), null, null));
        }
        return out;
    }

    private static Map<String, Activity> read() {
        try (InputStream in = NpcPlan.class.getResourceAsStream("/npc/activities.json")) {
            if (in == null) {
                throw new IllegalStateException("없음: /npc/activities.json");
            }
            Map<String, Object> raw = JSON.readValue(in, new TypeReference<Map<String, Object>>() { });
            List<Activity> list = JSON.convertValue(raw.get("activities"), new TypeReference<List<Activity>>() { });
            Map<String, Activity> out = new LinkedHashMap<>();
            list.forEach(a -> {
                if (out.put(a.id(), a) != null) {
                    throw new IllegalStateException("행동 id 가 겹침: " + a.id());
                }
            });
            return out;
        } catch (IOException e) {
            throw new IllegalStateException("npc/activities.json 을 읽지 못함", e);
        }
    }

    static Activity activity(String id) {
        Activity a = ACTIVITIES.get(id);
        if (a == null) {
            throw new IllegalStateException("모르는 작은 행동: " + id);
        }
        return a;
    }

    /** 그 주민 · 섬 날짜의 계획표 (from 까지 이어 붙인 것) */
    static List<Entry> of(String code, long day) {
        if (CACHE.size() > 64) {
            CACHE.clear(); // 섬 하루가 17분이라 오래된 날짜는 금방 안 쓴다
        }
        return CACHE.computeIfAbsent(code + ":" + day, k -> {
            List<Entry> today = withOverrides(code, day, withMeets(code, day));
            List<Entry> yesterday = withOverrides(code, day - 1, withMeets(code, day - 1));
            List<Entry> out = new ArrayList<>(today.size());
            String prev = yesterday.getLast().at();
            for (Entry e : today) {
                out.add(e.from(prev));
                prev = e.at();
            }
            return List.copyOf(out);
        });
    }

    /** 그 시각에 하는 행동 */
    static Entry at(String code, long day, int minute) {
        List<Entry> plan = of(code, day);
        for (Entry e : plan) {
            if (e.covers(minute)) {
                return e;
            }
        }
        return plan.getLast();
    }

    /** 자기 추첨 + 다른 주민이 걸어 온 만남 */
    static List<Entry> withMeets(String code, long day) {
        List<Entry> own = draw(NpcPeople.of(code), day);
        for (String other : NpcNotes.NPCS) {
            if (other.equals(code)) {
                continue;
            }
            for (Entry e : draw(NpcPeople.of(other), day)) {
                Meet m = activity(e.id()).meet();
                if (m == null || !code.equals(m.with())) {
                    continue;
                }
                own = overlay(own, e, m, other);
            }
        }
        return own;
    }

    /** 상대 주민(other)의 만남 행동 e 를 내 계획표 같은 시각 · 같은 자리에 끼운다 (내가 자는 중이면 안 끼움) */
    private static List<Entry> overlay(List<Entry> own, Entry e, Meet m, String other) {
        Entry mine = own.stream().filter(x -> x.covers(e.start())).findFirst().orElse(null);
        if (mine == null || "sleep".equals(mine.doing())) {
            return own;
        }
        Activity as = activity(m.as());
        Entry meet = new Entry(as.id(), e.at(), null, as.anim(), e.start(), e.end(), mine.slot(), mine.doing(), as.about(), as.mutter(),
                other, m.talk());
        List<Entry> out = new ArrayList<>();
        boolean placed = false;
        for (Entry x : own) {
            if (x.end() <= e.start()) {
                out.add(x);
                continue;
            }
            if (x.start() >= e.end()) {
                if (!placed) {
                    out.add(meet);
                    placed = true;
                }
                out.add(x);
                continue;
            }
            if (x.start() < e.start()) {
                out.add(x.span(x.start(), e.start()));
            }
            if (!placed) {
                out.add(meet);
                placed = true;
            }
            if (x.end() > e.end()) {
                out.add(x.span(e.end(), x.end()));
            }
        }
        if (!placed) {
            out.add(meet);
        }
        return out;
    }

    /** 칸 한 토막: 자정을 넘는 칸(예: 18:00 ~ 02:00)은 그 날의 [0, to) 와 [from, 24:00) 두 토막. first: 토막 안 행동 번호 시작 (씨앗이 겹치지 않게) */
    private record Segment(NpcPeople.Slot slot, int from, int to, int first) {
    }

    /** 칸마다 작은 행동을 차례로 뽑는다 (설계 5-3) */
    static List<Entry> draw(NpcPeople.Person p, long day) {
        List<Segment> segments = new ArrayList<>();
        for (NpcPeople.Slot s : p.day()) {
            int a = s.fromMinute(), b = s.toMinute();
            if (a < b) {
                segments.add(new Segment(s, a, b, 0));
            } else {
                segments.add(new Segment(s, 0, b, 100));
                segments.add(new Segment(s, a, (int) DAY, 0));
            }
        }
        segments.sort((x, y) -> Integer.compare(x.from(), y.from()));
        List<Entry> out = new ArrayList<>();
        java.util.Set<String> done = new java.util.HashSet<>();
        String prev = null;
        for (Segment seg : segments) {
            NpcPeople.Slot s = seg.slot();
            int slotIndex = p.day().indexOf(s);
            int t = seg.from(), to = seg.to();
            for (int k = seg.first(); t < to; k++) {
                Activity a = pick(p, s, slotIndex, day, k, t, prev, done);
                int end = Math.min(t + Math.max(10, a.minutes()), to);
                if (to - end < TAIL) {
                    end = to;
                }
                String meet = a.meet() == null ? null : a.meet().with();
                out.add(new Entry(a.id(), a.at(), null, a.anim(), t, end, s.slot(), s.doing(), a.about(), a.mutter(), meet,
                        a.meet() == null ? null : a.meet().talk()));
                done.add(a.id());
                prev = a.id();
                t = end;
            }
        }
        return out;
    }

    private static Activity pick(NpcPeople.Person p, NpcPeople.Slot s, int slotIndex, long day, int k, int minute, String prev,
            java.util.Set<String> done) {
        List<String> ids = s.pick();
        if (ids == null || ids.isEmpty()) {
            throw new IllegalStateException(p.code() + " " + s.slot() + " 칸에 pick 이 없음");
        }
        double energy = NpcState.energy(p, minute / 60.0);
        double[] score = new double[ids.size()];
        double sum = 0;
        for (int i = 0; i < ids.size(); i++) {
            score[i] = score(p, activity(ids.get(i)), energy, ids.get(i).equals(prev), done.contains(ids.get(i)));
            sum += score[i];
        }
        if (sum <= 0) {
            // 조건이 다 안 맞으면 조건 없이 (칸이 비지 않게)
            for (int i = 0; i < ids.size(); i++) {
                score[i] = Math.max(0, activity(ids.get(i)).base());
                sum += score[i];
            }
        }
        if (sum <= 0) {
            return activity(ids.getFirst());
        }
        double r = NpcState.seeded(p.code(), "plan", String.valueOf(day), String.valueOf(slotIndex), String.valueOf(k)) * sum;
        for (int i = 0; i < ids.size(); i++) {
            r -= score[i];
            if (r < 0) {
                return activity(ids.get(i));
            }
        }
        return activity(ids.getLast());
    }

    /** 점수 (설계 5-3): base × Π(1 + 축값 × 가중치) × 조건 × 반복 벌점 */
    static double score(NpcPeople.Person p, Activity a, double energy, boolean repeat, boolean doneToday) {
        if (a.onceADay() && doneToday) {
            return 0;
        }
        double s = a.base();
        Map<String, Double> w = a.weight() == null ? Map.of() : a.weight();
        s *= 1 + p.axes().ei() * w.getOrDefault("ei", 0.0);
        s *= 1 + p.axes().sn() * w.getOrDefault("sn", 0.0);
        s *= 1 + p.axes().tf() * w.getOrDefault("tf", 0.0);
        s *= 1 + p.axes().jp() * w.getOrDefault("jp", 0.0);
        if (a.needs() != null && a.needs().containsKey("energy") && !meets(a.needs().get("energy"), energy)) {
            return 0;
        }
        return Math.max(0, repeat ? s * REPEAT : s);
    }

    /** ">0.4" · "<0.8" */
    static boolean meets(String cond, double v) {
        String c = cond.strip();
        double x = Double.parseDouble(c.substring(1));
        return c.charAt(0) == '>' ? v > x : c.charAt(0) == '<' ? v < x : v == x;
    }

    /** 화면에 보낼 모양 (설계 5-4): about 은 서버 대답에만 쓴다 */
    static Map<String, Object> wire(Entry e) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.id());
        m.put("at", e.at());
        m.put("from", e.from());
        m.put("anim", e.anim());
        m.put("start", e.start());
        m.put("end", e.end());
        m.put("slot", e.slot());
        m.put("doing", e.doing());
        if (e.mutter() != null) {
            m.put("mutter", e.mutter());
        }
        if (e.meet() != null) {
            m.put("meet", e.meet());
            if (e.talk() != null) {
                m.put("talk", e.talk());
            }
        }
        return m;
    }

    private NpcPlan() {
    }
}
