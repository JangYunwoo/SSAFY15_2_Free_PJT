package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 하루 생활 (설계 5장 · 14장 4단계): 계획표 추첨 · 주민끼리 만남 · 대화 멈춤 · 혼잣말 묶음.
 */
class NpcPlanTest {

    static final long DAY = NpcState.day(Instant.parse("2026-10-24T03:00:00Z"));

    @Test
    @DisplayName("같은 (주민, 섬 날짜) → 같은 계획표 (캐시를 비워도) · 날짜가 다르면 대개 다름")
    void sameSeedSamePlan() {
        for (String code : NpcNotes.NPCS) {
            List<NpcPlan.Entry> a = NpcPlan.withMeets(code, DAY);
            List<NpcPlan.Entry> b = NpcPlan.withMeets(code, DAY);
            assertThat(a).isEqualTo(b).isNotSameAs(b);
            assertThat(NpcPlan.of(code, DAY)).hasSameSizeAs(a);
        }
        Set<List<String>> rangiDays = new HashSet<>();
        for (long d = DAY; d < DAY + 10; d++) {
            rangiDays.add(NpcPlan.of("rangi", d).stream().map(NpcPlan.Entry::id).toList());
        }
        assertThat(rangiDays).as("열흘 계획표가 다 같지는 않음").hasSizeGreaterThan(3);
    }

    @Test
    @DisplayName("계획표는 하루를 빈틈 없이 덮고, 칸의 하는 일 · pick 안의 행동 · 앞 행동 자리(from)가 이어짐")
    void coversTheDay() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person p = NpcPeople.of(code);
            for (long d = DAY; d < DAY + 30; d++) {
                List<NpcPlan.Entry> plan = NpcPlan.of(code, d);
                assertThat(plan.getFirst().start()).isZero();
                assertThat(plan.getLast().end()).isEqualTo(24 * 60);
                assertThat(plan.getFirst().from()).isEqualTo(NpcPlan.of(code, d - 1).getLast().at());
                for (int i = 0; i < plan.size(); i++) {
                    NpcPlan.Entry e = plan.get(i);
                    assertThat(e.end()).isGreaterThan(e.start());
                    if (i > 0) {
                        assertThat(e.start()).isEqualTo(plan.get(i - 1).end());
                        assertThat(e.from()).isEqualTo(plan.get(i - 1).at());
                    }
                    NpcPeople.Slot s = p.day().get(NpcState.slotIndex(p, e.start()));
                    assertThat(e.doing()).as(code + " " + e).isEqualTo(s.doing());
                    if (e.meet() == null || NpcPlan.activity(e.id()).meet() != null) {
                        assertThat(s.pick()).as(code + " " + s.slot()).contains(e.id());
                    }
                }
            }
        }
    }

    @Test
    @DisplayName("데이터: pick 의 행동이 다 있고 · 자리 · 동작 · 혼잣말 묶음이 노트에 있음 · 잠 칸은 섬 4~5시간")
    void data() {
        Set<String> anims = Set.of("stand", "sit", "crouch", "doze", "sleep");
        for (NpcPlan.Activity a : NpcPlan.ACTIVITIES.values()) {
            assertThat(a.at()).as(a.id()).isNotBlank();
            assertThat(anims).as(a.id()).contains(a.anim());
            assertThat(a.minutes()).as(a.id()).isBetween(10, 360);
            if (a.needs() != null) {
                assertThat(a.needs().keySet()).containsOnly("energy");
                a.needs().values().forEach(v -> assertThat(v).matches("[<>][0-9.]+"));
            }
            if (a.meet() != null) {
                assertThat(NpcNotes.NPCS).contains(a.meet().with());
                assertThat(NpcPlan.ACTIVITIES).containsKey(a.meet().as());
                assertThat(a.meet().talk()).hasSizeBetween(2, 4);
                for (List<String> line : a.meet().talk()) {
                    assertThat(NpcNotes.NPCS).contains(line.get(0));
                    assertThat(NpcGuard.blocked("", line.get(1))).as(line.get(1)).isEmpty();
                }
            }
        }
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person p = NpcPeople.of(code);
            Set<String> groups = new HashSet<>(((Map<?, ?>) ((Map<?, ?>) ((Map<?, ?>) NpcLines.ALL.get("npcs")).get(code)).get("mutter")).keySet()
                    .stream().map(String::valueOf).toList());
            for (NpcPeople.Slot s : p.day()) {
                for (String id : s.pick()) {
                    NpcPlan.Activity a = NpcPlan.activity(id);
                    if (a.mutter() != null) {
                        assertThat(groups).as(code + " 혼잣말 묶음 " + a.mutter()).contains(a.mutter());
                    }
                }
                if ("sleep".equals(s.doing())) {
                    int len = Math.floorMod(s.toMinute() - s.fromMinute(), 24 * 60); // 자정을 넘는 칸(22~03)도 길이대로
                    assertThat(len).as(code + " 잠 칸").isBetween(4 * 60, 5 * 60);
                }
            }
        }
    }

    @Test
    @DisplayName("주민끼리: 김싸피 심부름이 뽑힌 날은 몽실 사장도 같은 시각 같은 자리 (자주 뽑힘)")
    void meetLinesUp() {
        int met = 0;
        for (long d = DAY; d < DAY + 30; d++) {
            for (NpcPlan.Entry e : NpcPlan.of("rangi", d)) {
                if (!"errand_mongsil".equals(e.id())) {
                    continue;
                }
                met++;
                NpcPlan.Entry m = NpcPlan.at("mongsil", d, e.start());
                assertThat(m.id()).isEqualTo("meet_rangi");
                assertThat(m.at()).isEqualTo(e.at());
                assertThat(m.start()).isEqualTo(e.start());
                assertThat(m.end()).isEqualTo(e.end());
                assertThat(m.meet()).isEqualTo("rangi");
                assertThat(e.meet()).isEqualTo("mongsil");
                assertThat(m.talk()).isEqualTo(e.talk());
            }
        }
        assertThat(met).as("30일 중 심부름 날").isGreaterThan(15);
    }

    @Test
    @DisplayName("끝 기준: 섬 하루 동안 김싸피가 순찰 → 일 → 불빛 → 잠 · '지금 하는 일'을 계획표에서 읽음 (태그 · 상황 줄)")
    void rangiDay() {
        List<String> doing = NpcPlan.of("rangi", DAY).stream().map(NpcPlan.Entry::doing).distinct().toList();
        assertThat(doing).containsExactly("sleep", "patrol", "work", "watch_lights");
        NpcState state = new NpcState(new NpcStateTest.TestClock(NpcState.at(DAY, 12 * 60)));
        NpcState.Snapshot st = state.now("rangi");
        NpcPlan.Entry e = NpcPlan.at("rangi", DAY, 12 * 60);
        assertThat(st.activity()).isEqualTo(e);
        assertThat(st.tags()).containsEntry("activity", e.id()).containsEntry("doing", "work");
        assertThat(st.about()).isEqualTo(NpcPlan.activity(e.id()).about());
    }

    @Test
    @DisplayName("대화 멈춤 (5-5): 말이 이어지면 늘어남 · 한 사람 몫 3분 · 그 뒤 5분은 안 멈춤 · 닫았다 열어도 같은 몫 · 마지막 사람이 닫으면 풀림")
    void holds() {
        NpcHolds h = new NpcHolds();
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        Instant t = Instant.parse("2026-10-24T03:00:00Z");
        NpcHolds.Result r = h.hold("rangi", a, t, 1);
        assertThat(r.held()).isTrue();
        assertThat(r.changed()).isTrue();
        assertThat(r.until()).isEqualTo(t.plus(NpcHolds.TURN));
        // 30초마다 말 → 3분까지만 늘어남
        Instant last = null;
        for (int i = 1; i <= 8; i++) {
            r = h.hold("rangi", a, t.plusSeconds(30L * i), 1);
            if (r.held()) {
                last = r.until();
            }
        }
        assertThat(last).isEqualTo(t.plus(NpcHolds.BUDGET));
        assertThat(h.hold("rangi", a, t.plus(Duration.ofMinutes(4)), 1).held()).as("몫을 다 씀").isFalse();
        // 닫았다 열어도 쉬기 전엔 안 멈춤
        h.release("rangi", a, t.plus(Duration.ofMinutes(4)));
        assertThat(h.hold("rangi", a, t.plus(Duration.ofMinutes(6)), 1).held()).isFalse();
        // 몫이 끝나고(3분) 5분 쉬면 새 몫
        assertThat(h.hold("rangi", a, t.plus(Duration.ofMinutes(8)).plusSeconds(1), 1).held()).isTrue();

        // 둘이 붙잡으면 늦은 쪽까지 · 하나가 닫아도 남은 사람 몫까지 · 마지막이 닫으면 풀림
        Instant u = Instant.parse("2026-10-24T05:00:00Z");
        h.hold("mongsil", a, u, 1);
        NpcHolds.Result rb = h.hold("mongsil", b, u.plusSeconds(20), 1);
        assertThat(rb.until()).isEqualTo(u.plusSeconds(20).plus(NpcHolds.TURN));
        NpcHolds.Result ra = h.release("mongsil", b, u.plusSeconds(25));
        assertThat(ra.changed()).isTrue();
        assertThat(ra.until()).isEqualTo(u.plus(NpcHolds.TURN));
        NpcHolds.Result none = h.release("mongsil", a, u.plusSeconds(26));
        assertThat(none.changed()).isTrue();
        assertThat(none.until()).isNull();
        // 성실한 주민은 일 칸에서 몫이 짧음
        assertThat(NpcHolds.scale(NpcPeople.of("rangi"), "work")).isLessThan(1);
        assertThat(NpcHolds.scale(NpcPeople.of("rangi"), "patrol")).isEqualTo(1);
    }

    @Test
    @DisplayName("대화 멈춤 알림: 말을 걸면 섬 모두에게 hold · 자는 중이면 wake · 대화창을 닫으면 풀림 · 같이 가기 수락도 풀림")
    void holdBroadcast() {
        NpcChatServiceTest.FakeStage stage = new NpcChatServiceTest.FakeStage();
        NpcStateTest.TestClock clock = new NpcStateTest.TestClock(NpcState.at(DAY, 2 * 60));
        NpcChatService s = NpcChatServiceTest.service(stage, clock);
        NpcChatService.HoldReply r = s.hold(NpcChatServiceTest.ME, "rangi");
        assertThat(r.held()).isTrue();
        assertThat(stage.holds).singleElement().satisfies(m -> assertThat(m).containsEntry("code", "rangi").containsEntry("wake", true)
                .containsEntry("hold", r.until()));
        assertThat(s.plan(null)).extracting("holds").isEqualTo(Map.of("rangi", r.until()));
        s.leave(NpcChatServiceTest.ME, "rangi");
        assertThat(stage.holds).hasSize(2);
        assertThat(stage.holds.getLast()).containsEntry("hold", 0L);
        assertThat(s.plan(null)).extracting("holds").isEqualTo(Map.of());
    }

    @Test
    @DisplayName("계획표 API 모양: 오늘 · 내일 · 너무 먼 날은 400")
    void planShape() {
        NpcChatService s = NpcChatServiceTest.service(new NpcChatServiceTest.FakeStage(), new NpcStateTest.TestClock(NpcState.at(DAY, 600)));
        Map<String, Object> p = s.plan(null);
        assertThat(p).containsEntry("day", DAY).containsKeys("now", "holds", "linesVersion", "days");
        assertThat(((Map<?, ?>) p.get("days")).keySet().stream().map(String::valueOf).toList()).containsExactly(String.valueOf(DAY), String.valueOf(DAY + 1));
        assertThat(s.plan(DAY + 2)).containsEntry("day", DAY + 2);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> s.plan(DAY + 3)).hasMessageContaining("계획표");
        assertThat(NpcLines.VERSION).hasSize(12);
        // 8단계: 주민 목록(이름 · 화면 문구) · 데이터 생활 지점이 같이 감 → 화면은 코드 없이 새 주민을 세운다
        assertThat(p).containsKeys("spots", "people");
        assertThat(((Map<?, ?>) p.get("people")).keySet().stream().map(String::valueOf).toList()).containsExactlyInAnyOrderElementsOf(NpcNotes.NPCS);
        // 4번 작업 6단계: 6인방만 목소리 프로필(voices.json 칸 그대로)이 같이 감 · 나머지는 없음 (하위 호환)
        Map<?, ?> people = (Map<?, ?>) p.get("people");
        assertThat(((Map<?, ?>) ((Map<?, ?>) people.get("seoa")).get("voice")).keySet()).map(String::valueOf).contains("browser", "moods", "server");
        assertThat(((Map<?, ?>) people.get("rangi")).keySet()).map(String::valueOf).doesNotContain("voice");
        // 대화창 이름표 MBTI 칩 (설계 ai-npc-world D2): 주민 파일의 mbti 가 그대로 실린다
        assertThat(((Map<?, ?>) people.get("seohyun")).get("mbti")).isEqualTo("ENFP");
        assertThat(((Map<?, ?>) people.get("rangi")).get("mbti")).isEqualTo("ISFJ");
        assertThat(((Map<?, ?>) ((Map<?, ?>) p.get("days")).get(String.valueOf(DAY))).keySet().stream().map(String::valueOf).toList()).containsExactlyInAnyOrderElementsOf(NpcNotes.NPCS);
    }

    @Test
    @DisplayName("8a · 8b · 8c: 새 주민은 people 폴더에서 찾아지고, 각자 섬 날짜마다 같은 계획표 · 하루를 자기 시간표대로 (잠 → 일 → …)")
    void newResidentsLiveTheirDay() {
        assertThat(NpcNotes.NPCS).contains("rangi", "mongsil", "guide", "karaoke", "claw", "fashion", "fish", "bug", "stairs", "flight", "conductor",
                "factory", "kpop", "kart", "feed", "catchball");
        Map<String, List<String>> doing = Map.ofEntries(
                Map.entry("guide", List.of("sleep", "rest", "walk", "work", "walk")),
                Map.entry("karaoke", List.of("work", "rest", "sleep", "rest", "walk", "work")),
                Map.entry("claw", List.of("rest", "sleep", "rest", "walk", "work")),
                Map.entry("fashion", List.of("rest", "sleep", "walk", "work", "walk", "rest")),
                // 8b
                Map.entry("fish", List.of("sleep", "work", "rest", "work", "rest")),
                Map.entry("bug", List.of("sleep", "rest", "work", "rest", "work", "walk", "rest")),
                Map.entry("stairs", List.of("sleep", "walk", "work", "walk", "rest")),
                Map.entry("flight", List.of("rest", "sleep", "work", "rest")),
                Map.entry("conductor", List.of("rest", "sleep", "walk", "rest", "work", "rest")),
                // 8c
                Map.entry("factory", List.of("sleep", "rest", "work", "rest", "work", "rest")),
                Map.entry("kpop", List.of("rest", "sleep", "rest", "work", "rest", "work", "walk", "rest")),
                Map.entry("kart", List.of("rest", "sleep", "rest", "work", "rest", "work", "walk", "rest")),
                Map.entry("feed", List.of("sleep", "rest", "work", "rest")),
                Map.entry("catchball", List.of("rest", "sleep", "walk", "rest", "work", "rest")),
                // 4번 작업 3단계 6인방: 서현 낮잠 · 밤 클럽 / 유진 궁 아침 산책 · 문화재 일 / 도현 가게 · 밤 골목 / 우주 온실 · 한강 / 서아 9-6 · 퇴근 / 진욱 새벽 운동 · 개발 · 헬스
                Map.entry("seohyun", List.of("rest", "walk", "sleep", "rest", "work", "walk", "rest")),
                Map.entry("yujin", List.of("sleep", "rest", "walk", "work", "rest", "work", "walk", "rest")),
                Map.entry("dohyun", List.of("walk", "sleep", "rest", "work", "walk")),
                Map.entry("woojoo", List.of("rest", "sleep", "rest", "work", "walk", "rest")),
                Map.entry("seoa", List.of("rest", "sleep", "rest", "work", "rest", "work", "rest")),
                Map.entry("jinuk", List.of("sleep", "walk", "rest", "work", "rest", "work", "walk", "rest")));
        doing.forEach((code, expected) -> {
            NpcPlanTest.clear();
            List<NpcPlan.Entry> a = NpcPlan.of(code, DAY);
            NpcPlanTest.clear();
            assertThat(NpcPlan.of(code, DAY)).as(code + " 같은 날 · 같은 계획표 (캐시 없이)").isEqualTo(a);
            List<String> seen = new java.util.ArrayList<>();
            for (NpcPlan.Entry e : a) {
                if (seen.isEmpty() || !seen.getLast().equals(e.doing())) {
                    seen.add(e.doing());
                }
            }
            assertThat(seen).as(code + " 하루").isEqualTo(expected);
            // 생활 지점: 데이터 지점(world.json spots) · 같이 가기 명소 · 자기 미니 놀이 자리(host.<code>)
            for (NpcPlan.Entry e : a) {
                assertThat(NpcPeople.SPOTS.containsKey(e.at()) || NpcPersonas.PLACES.containsKey(e.at()) || e.at().equals("host." + code))
                        .as(code + " " + e.id() + " → " + e.at()).isTrue();
            }
        });
    }

    @Test
    @DisplayName("주민끼리 (5-7, 데이터만): 만남 행동이 뽑힌 날은 상대도 같은 시각 · 자리 · 대화 (자는 칸이 아니면) — 탕탕 ↔ 레미 · 두식 ↔ 첨벙 · 철이 ↔ 두식 · 피융 ↔ 첨벙 포함")
    void everyMeetLinesUp() {
        Map<String, Integer> met = new java.util.HashMap<>();
        for (String code : NpcNotes.NPCS) {
            for (long d = DAY; d < DAY + 30; d++) {
                for (NpcPlan.Entry e : NpcPlan.of(code, d)) {
                    NpcPlan.Meet m = NpcPlan.activity(e.id()).meet();
                    if (m == null) {
                        continue;
                    }
                    NpcPlan.Entry other = NpcPlan.at(m.with(), d, e.start());
                    if ("sleep".equals(other.doing())) {
                        continue;
                    }
                    met.merge(e.id(), 1, Integer::sum);
                    assertThat(other.id()).as(code + " " + e).isEqualTo(m.as());
                    assertThat(other.at()).isEqualTo(e.at());
                    assertThat(other.talk()).isEqualTo(e.talk());
                }
            }
        }
        System.out.println("30일 만남: " + met);
        assertThat(met).containsKeys("errand_mongsil", "tang_visit_remi", "dusik_pass_pier", "cheol_match_dusik", "piyung_fish_with_chum");
    }

    @Test
    @DisplayName("4번 작업 3단계: 6인방은 자기 동네 지점에서만 생활 · 도현 저녁 레이싱 트랙 · 서아 야근은 가끔 (4주에 몇 번)")
    void sixLiveInTheirTown() {
        Map<String, List<String>> town = Map.of(
                "seohyun", List.of("hongdae.", "karaoke.", "nodeul."),
                "yujin", List.of("bukchon.", "gyeongbok", "cheonggye."),
                "dohyun", List.of("seongsu.", "license."),
                "woojoo", List.of("gangseo.", "botanic.", "nodeul.", "noryangjin.", "yeouido."),
                "seoa", List.of("yeouido.", "b63."),
                "jinuk", List.of("gangnam."));
        Map<String, Integer> days = new java.util.HashMap<>();
        for (long d = DAY; d < DAY + 28; d++) {
            for (var t : town.entrySet()) {
                for (NpcPlan.Entry e : NpcPlan.of(t.getKey(), d)) {
                    if (e.meet() != null) {
                        continue; // 6단계: 만남 칸은 상대 동네일 수 있음
                    }
                    assertThat(t.getValue()).as(t.getKey() + " " + e.id() + " → " + e.at()).anyMatch(e.at()::startsWith);
                }
            }
            for (String id : List.of("dohyun_track", "seoa_overtime")) {
                String code = id.substring(0, id.indexOf('_'));
                if (NpcPlan.of(code, d).stream().anyMatch(e -> e.id().equals(id))) {
                    days.merge(id, 1, Integer::sum);
                }
            }
        }
        System.out.println("28일 중 트랙 · 야근 날: " + days);
        assertThat(days.getOrDefault("dohyun_track", 0)).as("도현 트랙 (주 1~5회)").isBetween(4, 20);
        assertThat(days.getOrDefault("seoa_overtime", 0)).as("서아 야근 (가끔)").isBetween(3, 18);
    }

    static final Map<String, String> SIX_MEETS = Map.of(
            "jinuk_dohyun_gym", "dohyun", "seoa_jinuk_coffee", "jinuk", "woojoo_seohyun_river", "seohyun",
            "seohyun_dohyun_shop", "dohyun", "woojoo_yujin_walk", "yujin", "yujin_seoa_tea", "seoa");

    @Test
    @DisplayName("4번 작업 6단계: 6인방 관계표 쌍이 만남 — 상대도 같은 시각 · 자리 · 대화, 자는 상대와는 안 잡힘 · 30일에 쌍마다 몇 번 · 하루 평균 1~4번")
    void sixMeetFriends() {
        Map<String, Integer> met = new java.util.HashMap<>();
        int total = 0;
        for (long d = DAY; d < DAY + 30; d++) {
            for (String code : List.of("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk")) {
                for (NpcPlan.Entry e : NpcPlan.of(code, d)) {
                    String with = SIX_MEETS.get(e.id());
                    if (with == null) {
                        continue;
                    }
                    assertThat(NpcPeople.relations(code)).as(code + " 관계표에 " + with).contains(with);
                    NpcPlan.Entry other = NpcPlan.at(with, d, e.start());
                    assertThat(other.doing()).as(e.id() + " 상대가 자는 중").isNotEqualTo("sleep");
                    assertThat(other.id()).isEqualTo(NpcPlan.activity(e.id()).meet().as());
                    assertThat(other.at()).isEqualTo(e.at());
                    assertThat(other.start()).isEqualTo(e.start());
                    assertThat(other.end()).isEqualTo(e.end());
                    assertThat(other.meet()).isEqualTo(code);
                    assertThat(other.talk()).isEqualTo(e.talk());
                    met.merge(e.id(), 1, Integer::sum);
                    total++;
                }
            }
        }
        System.out.println("6인방 30일 만남: " + met);
        assertThat(met).as("쌍마다 30일에 3번 이상").containsOnlyKeys(SIX_MEETS.keySet()).allSatisfy((k, v) -> assertThat(v).as(k).isGreaterThanOrEqualTo(3));
        assertThat(total).as("하루 평균 1~4번").isBetween(30, 120);
    }

    @Test
    @DisplayName("4번 작업 6단계: 6인방 상황 줄에 오늘 만남 (계획표에서 · 지남/지금/이따) · 기존 주민은 없음")
    void sixMeetSceneLine() {
        long day = -1;
        NpcPlan.Entry meet = null;
        for (long d = DAY; d < DAY + 30 && meet == null; d++) {
            for (NpcPlan.Entry e : NpcPlan.of("jinuk", d)) {
                if ("jinuk_dohyun_gym".equals(e.id())) {
                    meet = e;
                    day = d;
                }
            }
        }
        assertThat(meet).isNotNull();
        assertThat(NpcScene.meetLine("jinuk", day, meet.start() - 60)).contains("오늘 만남:", "강도현", "이따 만날 예정");
        assertThat(NpcScene.meetLine("jinuk", day, meet.start())).contains("지금 만나는 중");
        assertThat(NpcScene.meetLine("dohyun", day, meet.end())).contains("하진욱", "끝남", "턱걸이");
        assertThat(NpcScene.meetLine("rangi", day, 600)).isNull();
    }

    static void clear() {
        try {
            var f = NpcPlan.class.getDeclaredField("CACHE");
            f.setAccessible(true);
            ((Map<?, ?>) f.get(null)).clear();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
