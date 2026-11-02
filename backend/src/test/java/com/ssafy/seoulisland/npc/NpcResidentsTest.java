package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 주민 늘리기 (설계 8장 · 14장 8단계): 공통 뼈대 · 축별 결 · 말버릇 · 관계표 · 데이터만으로 주민 추가 · 같은 말에 F/T 주민이 다르게.
 */
class NpcResidentsTest {

    /** AI 주민 6인방 (4번 작업 1단계 설계 2장, 3단계에 people · notes 데이터로 추가) */
    static final List<String> SIX = List.of("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk");

    /** 모든 주민이 채우는 공통 뼈대 대답 주제 (8-4 첫 층 중 핵심 — 쉬는 모드에서 흔한 말이 fallback 으로 안 가게) */
    static final List<String> CORE = List.of("greet", "long_time", "bye", "good_night", "what_doing", "busy", "where_going", "today",
            "tomorrow", "meal", "hungry_me", "sleepy_me", "tired_you", "bored", "weather", "rain", "cold", "hot", "name", "age", "home",
            "family", "job", "like", "dislike", "fear", "dream", "worry", "origin", "friend", "love", "secret", "famous", "bell", "lights",
            "animal", "music", "food", "season", "joke", "photo", "sad_me", "hard_day", "exam_bad", "good_news", "work_bad",
            "birthday_me", "listen", "praise_me", "remember_me", "praise", "thanks", "sorry", "insult", "confess", "friend_ask", "laugh",
            "agree", "disagree", "really", "pardon", "go_back", "resting", "fallback");
    /** MBTI 유형 이름 (프롬프트 · 노트에 쓰지 않는다, 설계 4-1) */
    static final Pattern MBTI = Pattern.compile("(?<![A-Za-z])[EI][SN][TF][JP](?![A-Za-z])|MBTI|엠비티아이");

    @Test
    @DisplayName("데이터만으로 주민: people 폴더의 파일마다 성격 · 노트 · 계획표가 있다 (코드에 주민 목록 없음)")
    void residentsComeFromData() {
        assertThat(NpcPeople.CODES).containsExactlyInAnyOrderElementsOf(NpcNotes.NPCS)
                .contains("rangi", "mongsil", "guide", "karaoke", "claw", "fashion", "fish", "bug", "stairs", "flight", "conductor",
                        "factory", "kpop", "kart", "feed", "catchball")
                .containsAll(SIX)
                .hasSize(22);
        // 기존 16명이 MBTI 16가지를 하나씩 (설계 8-1, 유형 이름은 데이터에만 — 프롬프트엔 안 들어감) · 6인방도 서로 다른 6가지 (4번 작업 1단계)
        assertThat(NpcNotes.NPCS.stream().filter(c -> !SIX.contains(c)).map(c -> NpcPeople.of(c).mbti()).distinct().count()).isEqualTo(16);
        assertThat(SIX.stream().map(c -> NpcPeople.of(c).mbti()).distinct().count()).isEqualTo(6);
        for (String code : NpcNotes.NPCS) {
            NpcPersonas.Persona p = NpcPersonas.find(code).orElseThrow();
            assertThat(p.name()).isEqualTo(NpcPeople.of(code).name());
            assertThat(p.examples()).as(code + " 고정 예시").isNotEmpty();
            assertThat(NpcNotes.all(code)).as(code + " 노트").isNotEmpty();
            assertThat(NpcPlan.of(code, 0)).as(code + " 계획표").isNotEmpty();
            assertThat(NpcPeople.of(code).ui()).as(code + " 화면 문구").containsKeys("open", "guest", "busy", "queue", "resting", "missed", "stuck", "fallback");
        }
    }

    @Test
    @DisplayName("공통 뼈대 (8-4): 세계관 25 · 대답 · 버튼 주제마다 대답 방향이 있고, 모든 주민이 핵심 주제를 채운다 · 받는 말 · 키워드는 뼈대에서 물려받음")
    void skeleton() {
        assertThat(NpcNotes.metaSkeleton()).hasSize(25);
        for (NpcNotes.Skeleton s : NpcNotes.skeleton()) {
            assertThat(s.about()).as(s.topic()).isNotBlank();
            assertThat(NpcNotes.KINDS).as(s.topic()).contains(s.kind());
            if (s.axis() != null) {
                assertThat(NpcAxes.ORDER).as(s.topic()).contains(s.axis());
            }
        }
        Set<String> skeleton = new HashSet<>(NpcNotes.skeleton().stream().map(NpcNotes.Skeleton::topic).toList());
        assertThat(skeleton).containsAll(CORE).containsAll(NpcNotesTest.ACT_TOPICS);
        for (String code : NpcNotes.NPCS) {
            Set<String> topics = new HashSet<>(NpcNotes.all(code).stream().map(NpcNotes.Note::topic).toList());
            assertThat(topics).as(code + " 핵심 주제").containsAll(CORE);
        }
        // 새 주민 노트는 뼈대 주제의 받는 말 · 키워드를 안 써도 물려받는다
        NpcNotes.Note greet = NpcNotes.all("claw").stream().filter(n -> n.topic().equals("greet")).findFirst().orElseThrow();
        assertThat(greet.keys()).contains("안녕");
        assertThat(greet.kind()).isEqualTo("reply");
    }

    @Test
    @DisplayName("축별 결 (4-1): 프롬프트에 유형 이름 대신 행동 문장 — 주민마다 축 세기대로 · 유형 이름 · 밈 말 0")
    void axesBecomeBehaviour() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person person = NpcPeople.of(code);
            String prompt = NpcPersonas.find(code).orElseThrow().systemPrompt();
            assertThat(MBTI.matcher(prompt).find()).as(code + " 프롬프트에 유형 이름").isFalse();
            double[] v = { person.axes().ei(), person.axes().sn(), person.axes().tf(), person.axes().jp() };
            for (int i = 0; i < 4; i++) {
                NpcAxes.Pole pole = NpcAxes.pole(NpcAxes.ORDER.get(i), v[i]);
                if (pole != null) {
                    assertThat(prompt).as(code + " " + NpcAxes.ORDER.get(i)).contains(pole.prompt());
                }
            }
            for (NpcNotes.Note n : NpcNotes.all(code)) {
                n.replies().forEach(r -> assertThat(MBTI.matcher(r.text()).find()).as(n.id() + " 유형 이름").isFalse());
            }
        }
        // F 주민(레미)과 T 주민(탕탕)은 위로하는 법이 다르게 들어간다
        assertThat(NpcPersonas.find("karaoke").orElseThrow().systemPrompt()).contains("마음을 먼저 알아줘");
        assertThat(NpcPersonas.find("claw").orElseThrow().systemPrompt()).contains("해 볼 만한 방법을 먼저 말해");
    }

    @Test
    @DisplayName("말버릇 (8-3 tic): LLM 규칙에 비율이 들어가고, 노트도 그 비율로 쓴다 (비율 0.15 이상인 주민)")
    void ticRate() {
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Tic tic = NpcPeople.of(code).tic();
            assertThat(tic).as(code).isNotNull();
            assertThat(NpcPersonas.find(code).orElseThrow().systemPrompt()).as(code).contains("말버릇 '" + tic.word() + "'");
            List<String> lines = NpcNotes.all(code).stream().filter(n -> !"meta".equals(n.kind()))
                    .flatMap(n -> n.replies().stream().map(NpcNotes.Reply::text)).toList();
            double ratio = lines.stream().filter(t -> t.contains(tic.word())).count() / (double) lines.size();
            System.out.printf("말버릇 %s '%s': 노트 %.2f (목표 %.2f)%n", code, tic.word(), ratio, tic.rate());
            if (tic.rate() >= 0.15) {
                assertThat(ratio).as(code + " 말버릇 비율").isCloseTo(tic.rate(), org.assertj.core.data.Offset.offset(Math.max(0.07, tic.rate() * 0.35)));
            }
        }
    }

    @Test
    @DisplayName("관계표 (8-3): 사이는 아는 주민끼리 · 주민끼리의 사이는 about_<code> 노트로 대답")
    void relations() {
        Set<String> known = new HashSet<>(NpcPeople.RELATIONS.keySet());
        known.addAll(NpcNotes.NPCS);
        for (String code : NpcPeople.RELATIONS.keySet()) {
            List<String> with = NpcPeople.relations(code);
            assertThat(with).as(code + " 사이 2~4명").hasSizeBetween(2, 4);
            assertThat(known).as(code).containsAll(with);
        }
        for (String code : NpcNotes.NPCS) {
            Set<String> topics = new HashSet<>(NpcNotes.all(code).stream().map(NpcNotes.Note::topic).toList());
            for (String other : NpcPeople.relations(code)) {
                if (NpcNotes.NPCS.contains(other)) {
                    assertThat(topics).as(code + " → " + other).contains("about_" + other);
                }
            }
        }
        // 다른 주민 이름으로 물으면 그 주민 이야기 (쉬는 모드, 뼈대 키워드 = 주민 이름 · 부르는 말)
        assertThat(NpcNotes.pick("claw", "레미 알아?", NpcIntent.of("레미 알아?"), List.of()).note().topic()).isEqualTo("about_karaoke");
        assertThat(NpcNotes.pick("karaoke", "탕탕 어때?", NpcIntent.of("탕탕 어때?"), List.of()).note().topic()).isEqualTo("about_claw");
        assertThat(NpcNotes.pick("guide", "싸피 오빠 알아요?", NpcIntent.of("싸피 오빠 알아요?"), List.of()).note().topic()).isEqualTo("about_rangi");
        // 8b: 먼 친척 양 둘 · 꼭대기 얘기 사이 · 낚시터 이웃
        assertThat(NpcNotes.pick("conductor", "솜이 알아요?", NpcIntent.of("솜이 알아요?"), List.of()).note().topic()).isEqualTo("about_bug");
        assertThat(NpcNotes.pick("flight", "두식 알아요?", NpcIntent.of("두식 알아요?"), List.of()).note().topic()).isEqualTo("about_stairs");
        assertThat(NpcNotes.pick("stairs", "첨벙 아저씨 알아요?", NpcIntent.of("첨벙 아저씨 알아요?"), List.of()).note().topic()).isEqualTo("about_fish");
        // 8c: 장부 거래처 · 카트 수리 · 말없는 낚시 · 서로 걱정 · 동물 질문
        assertThat(NpcNotes.pick("factory", "몽실 사장 알아?", NpcIntent.of("몽실 사장 알아?"), List.of()).note().topic()).isEqualTo("about_mongsil");
        assertThat(NpcNotes.pick("factory", "부릉 알아?", NpcIntent.of("부릉 알아?"), List.of()).note().topic()).isEqualTo("about_kart");
        assertThat(NpcNotes.pick("kart", "철이 공장장 알아?", NpcIntent.of("철이 공장장 알아?"), List.of()).note().topic()).isEqualTo("about_factory");
        assertThat(NpcNotes.pick("catchball", "첨벙 아저씨 알아?", NpcIntent.of("첨벙 아저씨 알아?"), List.of()).note().topic()).isEqualTo("about_fish");
        assertThat(NpcNotes.pick("kpop", "누리 알아요?", NpcIntent.of("누리 알아요?"), List.of()).note().topic()).isEqualTo("about_feed");
        assertThat(NpcNotes.pick("feed", "피융 알아요?", NpcIntent.of("피융 알아요?"), List.of()).note().topic()).isEqualTo("about_catchball");
    }

    @Test
    @DisplayName("8단계 끝: 16명이 다 있으니 관계표(8-3)의 사이는 양쪽 다 대답한다 — A 의 사이에 B 가 있으면 B 도 about_A 노트가 있다")
    void relationsBothWays() {
        List<String> missing = new java.util.ArrayList<>();
        for (String a : NpcNotes.NPCS) {
            for (String b : NpcPeople.relations(a)) {
                boolean has = NpcNotes.all(b).stream().anyMatch(n -> n.topic().equals("about_" + a));
                if (!has) {
                    missing.add(b + " → about_" + a);
                }
            }
        }
        assertThat(missing).as("거꾸로 빠진 about 노트").isEmpty();
    }

    /** 이 주민이 이 말에 할 수 있는 대답 (쉬는 모드, 같은 무리 안 변형은 무작위라 여러 번) */
    static Set<String> replies(String code, String says, Map<String, String> tags) {
        Set<String> out = new HashSet<>();
        for (int i = 0; i < 40; i++) {
            NpcNotes.Pick p = NpcNotes.pick(code, says, NpcIntent.of(says), List.of(), tags);
            assertThat(p.note().topic()).as(code + " " + says).isEqualTo("hard_day");
            out.add(p.reply().text());
        }
        return out;
    }

    @Test
    @DisplayName("끝 기준: 같은 \"요즘 힘들어\" 에 F 주민(레미)은 마음 먼저, T 주민(탕탕)은 방법 먼저 — 두 대답이 겹치지 않음")
    void feelingVersusThinking() {
        Set<String> f = replies("karaoke", "요즘 힘들어", Map.of());
        Set<String> t = replies("claw", "요즘 힘들어", Map.of());
        System.out.println("요즘 힘들어 — 레미 " + f + " / 탕탕 " + t);
        assertThat(f).doesNotContainAnyElementsOf(t);
        assertThat(f).as("레미: 마음 먼저").allMatch(s -> s.contains("마음") || s.contains("속상") || s.contains("힘들었"));
        assertThat(t).as("탕탕: 방법 먼저").allMatch(s -> s.contains("해 보자") || s.contains("방법") || s.contains("뭐가"));
        assertThat(t).as("탕탕은 달래는 말로 시작하지 않음").noneMatch(s -> s.contains("속상"));
        // 다른 F 주민(별이 · 찰칵)도 마음 먼저
        for (String code : List.of("guide", "fashion")) {
            assertThat(replies(code, "요즘 힘들어", Map.of())).as(code).allMatch(s -> s.contains("마음") || s.contains("속상") || s.contains("힘들었"));
        }
    }

    @Test
    @DisplayName("8b: 같은 \"요즘 힘들어\" 에 F 주민(솜이)은 마음 먼저, T 주민(하늘 기장)은 무엇이 문제인지 · 방법 먼저 — 두 대답이 겹치지 않음")
    void feelingVersusThinking8b() {
        Set<String> f = replies("bug", "요즘 힘들어", Map.of());
        Set<String> t = replies("flight", "요즘 힘들어", Map.of());
        System.out.println("요즘 힘들어 — 솜이 " + f + " / 하늘 기장 " + t);
        assertThat(f).doesNotContainAnyElementsOf(t);
        assertThat(f).as("솜이: 마음 먼저").allMatch(s -> s.contains("마음") || s.contains("속상") || s.contains("힘들었"));
        assertThat(t).as("하늘 기장: 문제 · 방법 먼저").allMatch(s -> s.contains("해 봅시다") || s.contains("해 보십시오") || s.contains("방법")
                || s.contains("무엇이") || s.contains("뭐가"));
        assertThat(t).as("하늘 기장은 달래는 말로 시작하지 않음").noneMatch(s -> s.contains("속상") || s.contains("마음"));
        // 대화 모드 프롬프트도 축대로: 솜이 · 마에스트로 양은 마음 먼저, 하늘 기장 · 두식 · 첨벙은 방법 먼저
        for (String code : List.of("bug", "conductor")) {
            assertThat(NpcPersonas.find(code).orElseThrow().systemPrompt()).as(code).contains("마음을 먼저 알아줘");
        }
        for (String code : List.of("flight", "stairs", "fish")) {
            assertThat(NpcPersonas.find(code).orElseThrow().systemPrompt()).as(code).contains("해 볼 만한 방법을 먼저 말해");
        }
        // 다른 8b 주민도 같은 결: 마에스트로 양(F) 마음 먼저 · 두식 · 첨벙(T) 방법 먼저
        assertThat(replies("conductor", "요즘 힘들어", Map.of())).allMatch(s -> s.contains("마음") || s.contains("속상") || s.contains("힘들었"));
        for (String code : List.of("stairs", "fish")) {
            assertThat(replies(code, "요즘 힘들어", Map.of())).as(code)
                    .allMatch(s -> s.contains("해 보자") || s.contains("해 봐") || s.contains("방법") || s.contains("뭐가"))
                    .noneMatch(s -> s.contains("속상"));
        }
    }

    @Test
    @DisplayName("8c: 같은 \"요즘 힘들어\" 에 F 주민(누리)은 마음 먼저, T 주민(철이)은 무엇이 문제인지 · 방법 먼저 — 두 대답이 겹치지 않음")
    void feelingVersusThinking8c() {
        Set<String> f = replies("feed", "요즘 힘들어", Map.of());
        Set<String> t = replies("factory", "요즘 힘들어", Map.of());
        System.out.println("요즘 힘들어 — 누리 " + f + " / 철이 " + t);
        assertThat(f).doesNotContainAnyElementsOf(t);
        assertThat(f).as("누리: 마음 먼저").allMatch(s -> s.contains("마음") || s.contains("속상") || s.contains("힘들었"));
        assertThat(t).as("철이: 문제 · 방법 먼저").allMatch(s -> s.contains("방법") || s.contains("해 보자") || s.contains("해 봐") || s.contains("뭐가"));
        assertThat(t).as("철이는 달래는 말로 시작하지 않음").noneMatch(s -> s.contains("속상") || s.contains("마음"));
        // 대화 모드 프롬프트도 축대로: 누리 · 유나는 마음 먼저, 철이 · 부릉 · 피융은 방법 먼저
        for (String code : List.of("feed", "kpop")) {
            assertThat(NpcPersonas.find(code).orElseThrow().systemPrompt()).as(code).contains("마음을 먼저 알아줘");
            assertThat(replies(code, "요즘 힘들어", Map.of())).as(code).allMatch(s -> s.contains("마음") || s.contains("속상") || s.contains("힘들었"));
        }
        for (String code : List.of("factory", "kart", "catchball")) {
            assertThat(NpcPersonas.find(code).orElseThrow().systemPrompt()).as(code).contains("해 볼 만한 방법을 먼저 말해");
            assertThat(replies(code, "요즘 힘들어", Map.of())).as(code)
                    .allMatch(s -> s.contains("해 보자") || s.contains("해 봐") || s.contains("방법") || s.contains("뭐가"))
                    .noneMatch(s -> s.contains("속상"));
        }
    }
}
