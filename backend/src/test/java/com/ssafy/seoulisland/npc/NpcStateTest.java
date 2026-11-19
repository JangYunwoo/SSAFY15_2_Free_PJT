package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.QuestService;

/**
 * 주민 상태 (설계 4장 · 3단계 끝 기준). 시계를 손으로 돌려 고정한다:
 * <ul>
 *   <li>같은 "뭐 해?"에 아침 · 낮 · 밤 · 기분 나쁠 때 다른 대답</li>
 *   <li>기분이 서서히 변함: 칭찬 한 번 직후엔 태그 그대로 · 여러 계정이 실제 15분 잘해 주면 good · 한 계정이 놀림을 연타해도 calm 아래로 안 내려감 ·
 *       경계에서 태그가 깜빡이지 않음</li>
 *   <li>섬 시계 · 시간표 · 거절 조건 데이터</li>
 * </ul>
 */
class NpcStateTest {

    /** 손으로 돌리는 시계 */
    static final class TestClock extends Clock {
        Instant now;

        TestClock(Instant now) {
            this.now = now;
        }

        void plus(Duration d) {
            now = now.plus(d);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    /** 잠을 안 설친 섬 날짜 (바탕 기분이 성격 + 칸 그대로인 날) */
    static long calmDay(String code) {
        long day = NpcState.day(Instant.parse("2026-10-22T03:00:00Z"));
        while (NpcState.restless(NpcPeople.of(code), day)) {
            day++;
        }
        return day;
    }

    static TestClock at(String code, int hour, int minute) {
        return new TestClock(NpcState.at(calmDay(code), hour * 60 + minute));
    }

    @Test
    @DisplayName("섬 시계: 화면 net.islandMinutes · QuestService.islandHour 와 같은 식 (실제 7초 = 섬 10분, 0초 = 섬 7시) · 날짜 번호")
    void islandClock() {
        assertThat(NpcState.islandMinutes(Instant.EPOCH)).isEqualTo(420.0);
        assertThat(NpcState.islandMinutes(Instant.ofEpochSecond(7)) - 420).isCloseTo(10.0, within(1e-9));
        Instant now = Instant.parse("2026-10-24T05:17:31.250Z");
        assertThat(NpcState.minuteOfDay(now) / 60.0).isCloseTo(QuestService.islandHour(now), within(1 / 60.0));
        long day = NpcState.day(now);
        Instant noon = NpcState.at(day, 12 * 60);
        assertThat(NpcState.day(noon)).isEqualTo(day);
        assertThat(NpcState.minuteOfDay(noon)).isEqualTo(12 * 60);
        assertThat(NpcState.minuteOfDay(NpcState.at(day, 23 * 60 + 59))).isEqualTo(23 * 60 + 59);
        assertThat(NpcState.day(NpcState.at(day + 1, 0))).isEqualTo(day + 1);
        assertThat(Duration.between(NpcState.at(day, 0), NpcState.at(day + 1, 0)).toSeconds()).as("섬 하루 = 실제 16.8분").isEqualTo(1008);
    }

    @Test
    @DisplayName("시간표 · 태그: 김싸피 아침 순찰 · 낮 일 · 저녁 불빛 · 밤 잠 / 몽실 사장 장부 · 뒷방 · 기운 곡선")
    void scheduleAndTags() {
        NpcState rangi = new NpcState(at("rangi", 7, 30));
        Map<String, String> morning = rangi.now("rangi").tags();
        assertThat(morning).containsEntry("doing", "patrol").containsEntry("time", "morning").containsEntry("energy", "lively")
                .containsEntry("mood", "calm").containsEntry("bond", "new");
        assertThat(new NpcState(at("rangi", 12, 0)).now("rangi").tags()).containsEntry("doing", "work").containsEntry("time", "noon");
        assertThat(new NpcState(at("rangi", 19, 0)).now("rangi").tags()).containsEntry("doing", "watch_lights").containsEntry("time", "evening");
        // 2026-11-19: 주민은 자지 않는다 — 밤 칸은 저녁 활동(불빛 구경)을 이어 간다
        assertThat(new NpcState(at("rangi", 2, 0)).now("rangi").tags()).containsEntry("doing", "watch_lights").containsEntry("time", "night");
        assertThat(new NpcState(at("rangi", 23, 30)).now("rangi").tags()).containsEntry("energy", "tired");
        assertThat(NpcState.energy(NpcPeople.of("rangi"), 9)).isCloseTo(0.9, within(1e-9));
        assertThat(NpcState.energy(NpcPeople.of("rangi"), 23)).isCloseTo(0.25, within(1e-9)); // 22시 0.3 → 0시 0.2 사이
        assertThat(new NpcState(at("mongsil", 18, 0)).now("mongsil").tags()).containsEntry("slot", "ledger").containsEntry("doing", "work");
        assertThat(new NpcState(at("mongsil", 21, 0)).now("mongsil").tags()).containsEntry("slot", "backroom").containsEntry("doing", "rest");
    }

    @Test
    @DisplayName("주민 데이터 검사: 시간표가 하루를 빈틈 · 겹침 없이 덮음 · 태그 이름 · 행동 이름 · 장소 꼬리표 · 확률 식")
    void peopleData() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person p = NpcPeople.of(code);
            for (int m = 0; m < 24 * 60; m++) {
                int minute = m;
                assertThat(p.day().stream().filter(s -> s.covers(minute)).count()).as(code + " " + m + "분").isEqualTo(1);
            }
            for (NpcPeople.Slot s : p.day()) {
                assertThat(NpcNotes.TAGS.get("doing")).as(code + " doing").contains(s.doing());
                assertThat(NpcNotes.TAGS.get("slot")).as(code + " slot").contains(s.slot());
                assertThat(Math.abs(p.base() + s.mood())).as(code + " 바탕 기분").isLessThanOrEqualTo(0.3);
            }
            for (NpcPeople.Refuse r : p.refuse()) {
                NpcPeople.Cond c = r.cond();
                if (c.doing() != null) {
                    assertThat(NpcNotes.TAGS.get("doing")).containsAll(c.doing());
                }
                if (c.mood() != null) {
                    assertThat(NpcNotes.TAGS.get("mood")).containsAll(c.mood());
                }
                if (c.slot() != null) {
                    assertThat(p.day().stream().map(NpcPeople.Slot::slot).toList()).containsAll(c.slot());
                }
                if (c.action() != null) {
                    c.action().forEach(a -> assertThat(NpcAction.of(a)).as(a).isPresent());
                }
                if (c.bond_below() != null) {
                    assertThat(NpcPeople.BONDS).contains(c.bond_below());
                }
                if (c.place_tag() != null) {
                    Set<String> known = new HashSet<>();
                    NpcPeople.PLACE_TAGS.values().forEach(known::addAll);
                    assertThat(known).containsAll(c.place_tag());
                }
                if (c.chance_by() != null) {
                    double chance = NpcPeople.eval(c.chance_by(), NpcState.vars(p, null));
                    assertThat(chance).as(code + " " + c.chance_by()).isBetween(0.0, 1.0);
                }
            }
        }
        assertThat(NpcPeople.eval("0.5 - ei/2", Map.of("ei", -0.4))).isCloseTo(0.7, within(1e-9));
        assertThat(NpcPeople.eval("(1 + jp) * 0.5", Map.of("jp", -0.8))).isCloseTo(0.1, within(1e-9));
        assertThat(NpcPeople.PLACE_TAGS.keySet()).allMatch(k -> NpcPersonas.PLACES.containsKey(k) || NpcIntent.GAMES.containsKey(k));
    }

    /** 이 상태에서 "뭐 해?" 에 나올 수 있는 대답들 (같은 무리 안 변형은 무작위라 여러 번 뽑는다) */
    static Set<String> whatDoing(String code, NpcState state) {
        Map<String, String> tags = state.now(code).tags();
        Set<String> out = new HashSet<>();
        for (int i = 0; i < 30; i++) {
            NpcNotes.Pick p = NpcNotes.pick(code, "뭐 해?", NpcIntent.of("뭐 해?"), List.of(), tags);
            assertThat(p.note().topic()).isEqualTo("what_doing");
            out.add(p.reply().text());
        }
        return out;
    }

    @Test
    @DisplayName("끝 기준: 같은 '뭐 해?'에 아침 · 낮 · 밤 · 기분 나쁠 때 다른 대답 (김싸피 · 몽실 사장)")
    void whatDoingByState() {
        for (String code : NpcNotes.NPCS) {
            Set<String> morning = whatDoing(code, new NpcState(at(code, 7, 30)));
            Set<String> noon = whatDoing(code, new NpcState(at(code, 12, 0)));
            Set<String> night = whatDoing(code, new NpcState(at(code, 2, 0)));
            NpcState sad = new NpcState(at(code, 12, 0));
            sad.force(code, -0.5, -0.5);
            assertThat(sad.now(code).tag("mood")).isEqualTo("down");
            Set<String> down = whatDoing(code, sad);
            List<Set<String>> all = List.of(morning, noon, night, down);
            for (int i = 0; i < all.size(); i++) {
                for (int j = i + 1; j < all.size(); j++) {
                    assertThat(all.get(i)).as(code + " " + i + " vs " + j).doesNotContainAnyElementsOf(all.get(j));
                }
            }
            System.out.printf("%s 뭐 해? 아침 %s / 낮 %s / 밤 %s / 기분 나쁨 %s%n", code, morning, noon, night, down);
        }
        assertThat(whatDoing("rangi", new NpcState(at("rangi", 2, 0)))).noneMatch(t -> t.contains("자고 있었어"));
    }

    @Test
    @DisplayName("끝 기준: 칭찬 한 번 직후엔 태그 그대로 (가려는 기분만 조금 오르고, 지금 기분은 몇 분 걸려 따라옴)")
    void onePraiseIsSlow() {
        TestClock clock = at("rangi", 12, 0);
        NpcState state = new NpcState(clock);
        NpcState.Snapshot before = state.now("rangi");
        double push = state.event("rangi", UUID.randomUUID(), NpcIntent.PRAISE);
        // 0.15 × F 배율 1.3 × 자존심 1.21 × (1 − |target|), 한 사람 몫 0.2 까지
        assertThat(push).isCloseTo(Math.min(NpcState.PLAYER_CAP, 0.15 * 1.3 * (1 + 0.7 * 0.3) * (1 - Math.abs(before.target()))), within(1e-9));
        NpcState.Snapshot after = state.now("rangi");
        assertThat(after.target()).isGreaterThan(before.target());
        assertThat(after.mood()).isEqualTo(before.mood());
        assertThat(after.tag("mood")).isEqualTo("calm");
        clock.plus(Duration.ofMinutes(3));
        NpcState.Snapshot later = state.now("rangi");
        assertThat(later.mood()).isGreaterThan(before.mood());
        assertThat(later.tag("mood")).as("3분 뒤에도 칭찬 한 번으로는 calm").isEqualTo("calm");
    }

    @Test
    @DisplayName("끝 기준: 여러 계정이 실제 15분 동안 잘해 주면 good (2분마다 다른 사람이 칭찬 · 고마워, 처음 몇 분은 calm)")
    void manyKindAccountsMakeGood() {
        for (String code : NpcNotes.NPCS) {
            TestClock clock = at(code, 9, 0);
            NpcState state = new NpcState(clock);
            List<String> tags = new ArrayList<>();
            for (int minute = 0; minute < 15; minute++) {
                if (minute % 2 == 0) {
                    state.event(code, UUID.randomUUID(), minute % 4 == 0 ? NpcIntent.PRAISE : NpcIntent.THANKS); // 2분마다 다른 사람
                }
                clock.plus(Duration.ofMinutes(1));
                tags.add(state.now(code).tag("mood"));
            }
            System.out.printf("%s 잘해 줌 1분마다 기분 태그 %s (mood %.2f)%n", code, tags, state.now(code).mood());
            assertThat(tags.subList(0, 3)).as(code + " 처음 3분은 그대로").containsOnly("calm");
            assertThat(tags.getLast()).as(code + " 15분 뒤").isIn("good", "great");
        }
    }

    @Test
    @DisplayName("끝 기준: 한 계정이 놀림을 실제 2시간 연타해도 calm 아래로 안 내려감 (한 사람 몫 1시간 ±0.2 · 되풀이 줄임)")
    void oneSpammerNeverDown() {
        for (String code : NpcNotes.NPCS) {
            TestClock clock = at(code, 9, 0);
            NpcState state = new NpcState(clock);
            UUID troll = UUID.randomUUID();
            double lowest = 1;
            for (int i = 0; i < 2 * 60 * 6; i++) { // 10초마다
                state.event(code, troll, NpcIntent.INSULT);
                clock.plus(Duration.ofSeconds(10));
                NpcState.Snapshot st = state.now(code);
                lowest = Math.min(lowest, st.mood());
                assertThat(st.tag("mood")).as(code + " " + i).isNotEqualTo("down");
            }
            System.out.printf("%s 한 계정 놀림 2시간: 가장 낮은 기분 %.2f%n", code, lowest);
            assertThat(lowest).isGreaterThan(NpcState.DOWN_OUT);
        }
        // 같은 사람 되풀이: 두 번째 절반 · 세 번째부터 0
        NpcState state = new NpcState(at("mongsil", 12, 0));
        UUID one = UUID.randomUUID();
        double first = state.event("mongsil", one, NpcIntent.PRAISE);
        double second = state.event("mongsil", one, NpcIntent.PRAISE);
        assertThat(second).isLessThan(first * 0.55).isGreaterThan(0);
        assertThat(state.event("mongsil", one, NpcIntent.PRAISE)).isZero();
        assertThat(first).as("몽실 사장 T 배율 0.8 × 자존심 1.15").isCloseTo(0.15 * 0.8 * 1.15 * (1 - Math.abs(NpcState.base(NpcPeople.of("mongsil"),
                NpcState.at(calmDay("mongsil"), 12 * 60)))), within(0.01));
    }

    @Test
    @DisplayName("끝 기준: 경계에서 태그가 깜빡이지 않음 (들어갈 때 · 나올 때 0.05 여유)")
    void noFlicker() {
        int level = 1;
        int changes = 0;
        for (int i = 0; i < 100; i++) {
            int next = NpcState.level(level, i % 2 == 0 ? 0.31 : 0.27); // good 경계(0.30) 근처를 오락가락
            changes += next != level ? 1 : 0;
            level = next;
        }
        assertThat(changes).as("calm → good 한 번만").isEqualTo(1);
        assertThat(NpcState.level(2, 0.26)).isEqualTo(2);
        assertThat(NpcState.level(2, 0.24)).isEqualTo(1);
        assertThat(NpcState.level(1, -0.34)).isEqualTo(1);
        assertThat(NpcState.level(1, -0.36)).isEqualTo(0);
        assertThat(NpcState.level(0, -0.31)).isEqualTo(0);
        assertThat(NpcState.level(0, -0.29)).isEqualTo(1);
        assertThat(NpcState.level(3, 0.61)).isEqualTo(3);
        assertThat(NpcState.level(3, 0.59)).isEqualTo(2);

        // 실제로: 기분이 good 경계 근처일 때 칭찬 · 놀림이 번갈아 와도 30초마다 본 태그는 한 번 넘게 바뀌지 않는다
        TestClock clock = at("rangi", 12, 0);
        NpcState state = new NpcState(clock);
        state.force("rangi", 0.31, 0.29);
        String last = state.now("rangi").tag("mood");
        int flips = 0;
        for (int i = 0; i < 40; i++) {
            state.event("rangi", UUID.randomUUID(), i % 2 == 0 ? NpcIntent.INSULT : NpcIntent.PRAISE);
            clock.plus(Duration.ofSeconds(30));
            String tag = state.now("rangi").tag("mood");
            flips += tag.equals(last) ? 0 : 1;
            last = tag;
        }
        assertThat(flips).isLessThanOrEqualTo(1);
    }

    @Test
    @DisplayName("기분은 바탕으로 돌아가고 · 서버를 다시 켜면 바탕에서 시작 · 하루 흐름(칸마다 바탕)")
    void returnsToBase() {
        TestClock clock = at("rangi", 9, 0);
        NpcState state = new NpcState(clock);
        state.force("rangi", 0.6, 0.6);
        clock.plus(Duration.ofMinutes(5)); // 섬 7시간 남짓 → 저녁 불빛 칸 (바탕 +0.25)
        NpcState.Snapshot st = state.now("rangi");
        assertThat(st.mood()).isLessThan(0.6);
        assertThat(st.target()).isLessThan(0.6);
        NpcState restarted = new NpcState(clock);
        NpcState.Snapshot fresh = restarted.now("rangi");
        assertThat(fresh.mood()).isEqualTo(fresh.base());
        assertThat(fresh.target()).isEqualTo(fresh.base());
        assertThat(new NpcState(at("rangi", 19, 0)).now("rangi").base()).isCloseTo(0.25, within(1e-9));
        assertThat(new NpcState(at("rangi", 6, 0)).now("rangi").base()).isCloseTo(0.0, within(1e-9));
    }

    @Test
    @DisplayName("사교 기운: 실제 10분 안에 서로 다른 사람이 5명 넘게 말을 걸면 I(김싸피)는 조금 가라앉고 E(몽실 사장)는 밝아짐 · 한 사람 여러 마디는 한 번")
    void socialEnergy() {
        TestClock clock = at("rangi", 12, 0);
        NpcState rangi = new NpcState(clock);
        double start = rangi.now("rangi").target();
        UUID same = UUID.randomUUID();
        for (int i = 0; i < 10; i++) {
            rangi.talked("rangi", same);
        }
        for (int i = 0; i < 4; i++) {
            rangi.talked("rangi", UUID.randomUUID());
        }
        assertThat(rangi.now("rangi").target()).as("5명까지는 그대로").isEqualTo(start);
        rangi.talked("rangi", UUID.randomUUID());
        rangi.talked("rangi", UUID.randomUUID());
        assertThat(rangi.now("rangi").target()).as("6번째 사람부터 조금 −").isLessThan(start).isGreaterThan(start - 0.05);

        NpcState mongsil = new NpcState(at("mongsil", 12, 0));
        double m0 = mongsil.now("mongsil").target();
        for (int i = 0; i < 6; i++) {
            mongsil.talked("mongsil", UUID.randomUUID());
        }
        assertThat(mongsil.now("mongsil").target()).isGreaterThan(m0);
    }

    @Test
    @DisplayName("거절 조건(데이터): 자는 칸 · 물가 · 몽실 사장 먼 길 걷기(차는 됨) · 일 칸 확률은 씨앗 난수 (같은 사람 · 같은 칸이면 연타해도 같은 결과)")
    void refuseRules() {
        UUID me = UUID.randomUUID();
        NpcState night = new NpcState(at("rangi", 2, 0));
        assertThat(night.refuse(night.now("rangi"), me, NpcAction.GO_WALK, "gyeongbok")).as("자는 칸 거절은 없어짐").isEmpty();
        NpcState evening = new NpcState(at("rangi", 19, 0));
        assertThat(evening.refuse(evening.now("rangi"), me, NpcAction.GO_WALK, "namsan")).isEmpty();
        assertThat(evening.refuse(evening.now("rangi"), me, NpcAction.PLAY, "fish")).get().extracting(NpcPeople.Refuse::note)
                .isEqualTo("refuse.water");

        NpcState shop = new NpcState(at("mongsil", 19, 0)); // 장부 칸: 확률 거절 없음
        assertThat(shop.refuse(shop.now("mongsil"), me, NpcAction.GO_WALK, "namsan")).get().extracting(NpcPeople.Refuse::note)
                .isEqualTo("refuse.knee");
        assertThat(shop.refuse(shop.now("mongsil"), me, NpcAction.GO_RIDE, "namsan")).isEmpty();
        assertThat(shop.refuse(shop.now("mongsil"), me, NpcAction.GO_WALK, "gyeongbok")).isEmpty();

        NpcState work = new NpcState(at("rangi", 12, 0));
        NpcState.Snapshot st = work.now("rangi");
        int refused = 0;
        for (int i = 0; i < 400; i++) {
            UUID who = new UUID(0, i);
            boolean a = work.refuse(st, who, NpcAction.GO_WALK, "gyeongbok").isPresent();
            assertThat(work.refuse(st, who, NpcAction.GO_WALK, "gyeongbok").isPresent()).as("연타해도 같은 결과").isEqualTo(a);
            refused += a ? 1 : 0;
            assertThat(work.refuse(st.with("bond", "known"), who, NpcAction.FOLLOW, "")).as("따라가기는 일 칸 확률 조건 밖 (아는 사이면 낯가림도 없음)").isEmpty();
        }
        double chance = 0.1 - NpcPeople.of("rangi").axes().jp() * 0.2; // 0.24
        assertThat(refused / 400.0).isCloseTo(chance, within(0.08));
    }

    @Test
    @DisplayName("8c 철이 쉬는 날 (8-2, 데이터 + 식 이름 dayoff): 섬 날짜 이레마다 하루, 그날 오후(14~17시)만 같이 가기 수락 · 일하는 날은 일 칸도 쉬는 칸도 거절")
    void factoryDayOff() {
        long work = calmDay("factory");
        while (NpcState.dayOff(work)) {
            work++;
        }
        long off = work;
        while (!NpcState.dayOff(off)) {
            off++;
        }
        assertThat(off - work).isLessThan(7);
        assertThat(refuseAt("factory", work, 15, NpcAction.GO_WALK, "namsan")).contains("refuse.working");
        assertThat(refuseAt("factory", work, 19, NpcAction.GO_RIDE, "namsan")).contains("refuse.workday");
        assertThat(refuseAt("factory", work, 19, NpcAction.FOLLOW, "")).contains("refuse.workday");
        assertThat(refuseAt("factory", off, 15, NpcAction.GO_WALK, "namsan")).isEmpty();
        assertThat(refuseAt("factory", off, 15, NpcAction.GO_RIDE, "gyeongbok")).isEmpty();
        assertThat(refuseAt("factory", off, 10, NpcAction.GO_WALK, "namsan")).contains("refuse.dayoff_hours");
        assertThat(refuseAt("factory", off, 19, NpcAction.GO_WALK, "namsan")).contains("refuse.dayoff_hours");
        assertThat(refuseAt("factory", off, 3, NpcAction.GO_WALK, "namsan")).isNotEqualTo(java.util.Optional.of("refuse.sleepy"));
        // 다른 주민은 dayoff 를 안 씀 → 날짜와 상관없음
        assertThat(NpcPeople.eval("1 - dayoff", NpcState.vars(NpcPeople.of("factory"), null))).isEqualTo(1.0);
    }

    static java.util.Optional<String> refuseAt(String code, long day, int hour, NpcAction action, String target) {
        NpcState s = new NpcState(new TestClock(NpcState.at(day, hour * 60)));
        return s.refuse(s.now(code), UUID.randomUUID(), action, target).map(NpcPeople.Refuse::note);
    }

    @Test
    @DisplayName("대화 · 버튼에서: 칭찬 의도가 기분을 밀고 · 싫은 걸 시켜 거절하면(물가) 기분이 조금 내려감")
    void eventsFromChatAndButtons() {
        NpcChatServiceTest.FakeMemory memory = new NpcChatServiceTest.FakeMemory();
        NpcChatService s = NpcChatServiceTest.service(NpcChatServiceTest.seated(0, 0), true, 100, new NpcChatServiceTest.FakeStage(), memory);
        double t0 = s.state().now("rangi").target();
        s.chat(NpcChatServiceTest.ME, "rangi", NpcChatServiceTest.say("너 진짜 멋지다"));
        double t1 = s.state().now("rangi").target();
        assertThat(t1).isGreaterThan(t0);
        NpcChatService on = NpcChatServiceTest.service(NpcChatServiceTest.seated(1, 1), true, 100, new NpcChatServiceTest.FakeStage(), memory);
        double before = on.state().now("rangi").target();
        PlayerPrincipal me = NpcChatServiceTest.ME;
        assertThat(on.act(me, "rangi", new NpcChatService.ActRequest("play", null, "fish", null)).ok()).isFalse();
        assertThat(on.state().now("rangi").target()).isLessThan(before);
    }
}
