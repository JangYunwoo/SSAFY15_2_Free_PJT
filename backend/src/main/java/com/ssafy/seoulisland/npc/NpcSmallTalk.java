package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * S11 알고리즘 스몰토크. 이름·나이·취미·날씨·밥·요즘 하는 일은 LLM 없이 답한다.
 * 주민별 사실과 MBTI 말씨 조각을 섞고, 기존 최근 변형 20개 이력으로 같은 답을 피한다.
 */
final class NpcSmallTalk {

    static final List<String> TOPICS = List.of("name", "age", "hobby", "weather", "meal", "current");
    static final int VARIANTS = 10;

    record Fragments(List<String> greet, List<String> comment) {
    }

    record Mbti(Fragments casual, Fragments polite) {
    }

    record Config(Map<String, Map<String, List<String>>> templates, Map<String, Mbti> mbti) {
    }

    record PersonFact(int age, List<String> foods) {
    }

    record Pick(String text, String variant, String topic) {
    }

    private static final JsonMapper JSON = JsonMapper.builder()
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
    private static final Config CONFIG = read("/npc/smalltalk.json", Config.class);
    private static final Map<String, PersonFact> PEOPLE = read("/npc/smalltalk-people.json",
            new TypeReference<LinkedHashMap<String, PersonFact>>() { });

    private static final Map<String, Pattern> QUESTIONS = Map.of(
            "name", Pattern.compile("(네|너|주민)?\\s*이름(이|은)?\\s*(뭐|무엇|알려|말해)|누구(야|세요|예요|냐)|자기\\s*소개(해|해줘|해요)"),
            "age", Pattern.compile("몇\s*살|나이|연세"),
            "hobby", Pattern.compile("취미|뭐\s*좋아|무엇을\s*좋아|좋아하는\s*(거|것)|쉴\s*때"),
            "weather", Pattern.compile("날씨\\s*(어때|어떠|어떤|알려|좋아\\?|좋니|좋냐)|덥니|더워\\?|추워\\?|춥니|비\\s*(와\\?|오니|오냐)|눈\\s*(와\\?|오니|오냐)|바람\\s*(불어\\?|부니)"),
            "meal", Pattern.compile("밥\\s*(먹었|먹니|먹었어|뭐|어때)|식사\\s*(했|뭐)|뭐\\s*(먹|먹었)|배고프니|배고파\\?"),
            "current", Pattern.compile("요즘\s*(뭐|무엇)|뭐\s*(해|하니|하세요|합니까)|무엇을\s*(해|하세요)|근황"));

    static Pick pick(String code, String message, List<String> recent, NpcState.Snapshot now) {
        String topic = topic(message);
        NpcPeople.Person person = NpcPeople.find(code).orElse(null);
        PersonFact fact = PEOPLE.get(code);
        if (topic == null || person == null || fact == null || now == null) {
            return null;
        }
        boolean polite = NpcMbti.polite(person.style());
        String style = polite ? "polite" : "casual";
        List<String> templates = CONFIG.templates().getOrDefault(topic, Map.of()).getOrDefault(style, List.of());
        Mbti mbti = CONFIG.mbti().get(person.mbti());
        Fragments fragments = mbti == null ? null : polite ? mbti.polite() : mbti.casual();
        if (templates.size() < 5 || fragments == null || fragments.greet().isEmpty() || fragments.comment().isEmpty()) {
            return null;
        }
        List<String> variants = new ArrayList<>(VARIANTS);
        for (int i = 0; i < VARIANTS; i++) {
            variants.add(render(topic, templates.get(i % templates.size()), i, person, fact, fragments, now));
        }
        for (int i = 0; i < variants.size(); i++) {
            String id = variant(code, topic, i);
            if (recent == null || !recent.contains(id)) {
                return new Pick(variants.get(i), id, topic);
            }
        }
        int i = Math.floorMod((message == null ? 0 : message.hashCode()) + now.minute(), variants.size());
        return new Pick(variants.get(i), variant(code, topic, i), topic);
    }

    static String topic(String message) {
        String said = NpcIntent.normalize(message == null ? "" : message).replaceAll("\\s+", " ").strip();
        // "이름이 뭐야"는 name, "요즘 뭐 해"는 current처럼 더 구체적인 주제를 먼저 본다.
        for (String topic : List.of("current", "age", "name", "hobby", "weather", "meal")) {
            if (QUESTIONS.get(topic).matcher(said).find()) {
                return topic;
            }
        }
        return null;
    }

    private static String render(String topic, String template, int i, NpcPeople.Person person, PersonFact fact,
            Fragments fragments, NpcState.Snapshot now) {
        List<String> likes = person.character() == null || person.character().likes() == null
                ? List.of("동네 걷기", "조용히 쉬기") : person.character().likes();
        String hobby = likes.get(i % likes.size());
        String food = fact.foods().get(i % fact.foods().size());
        String greet = fragments.greet().get(i % fragments.greet().size());
        String comment = fragments.comment().get((i / fragments.greet().size()) % fragments.comment().size());
        List<String> daily = dailyFacts(person.code(), now);
        String factLine = daily.get(i % daily.size());
        String text = template.replace("{name}", person.name())
                .replace("{age}", String.valueOf(fact.age()))
                .replace("{hobby}", hobby)
                .replace("{food}", food)
                .replace("{time}", time(now.tag("time")))
                .replace("{about}", trimEnd(now.about()))
                .replace("{greet}", greet)
                .replace("{comment}", comment)
                .replace("{fact}", factLine)
                .replaceAll("\\s+", " ").strip();
        String[] sentences = text.split("(?<=[.?!…])\\s+");
        if (sentences.length > 2) {
            text = sentences[0] + " " + sentences[1];
        }
        return text.length() <= NpcChatService.MAX_SPEECH ? text : text.substring(0, NpcChatService.MAX_SPEECH - 1).stripTrailing() + "…";
    }

    static List<String> dailyFacts(String code, NpcState.Snapshot now) {
        List<String> out = new ArrayList<>();
        out.add("지금 " + trimEnd(now.about()) + ".");
        NpcCareer.Result yesterday = NpcCareer.yesterday(code, now.day());
        if (yesterday != null) {
            out.add("어제 " + trimEnd(yesterday.line()) + ".");
        }
        NpcCareer.Quest quest = NpcCareer.quest(code, now.day());
        if (quest != null) {
            out.add(trimEnd(quest.line()) + ".");
        }
        String meet = NpcScene.meetLine(code, now.day(), now.minute());
        if (meet != null) {
            out.add(trimEnd(meet) + ".");
        }
        return List.copyOf(out);
    }

    private static String time(String tag) {
        return switch (tag == null ? "" : tag) {
            case "dawn" -> "새벽";
            case "morning" -> "아침";
            case "noon" -> "한낮";
            case "afternoon" -> "오후";
            case "evening" -> "저녁";
            default -> "밤";
        };
    }

    private static String trimEnd(String text) {
        if (text == null || text.isBlank()) {
            return "할 일 하는 중";
        }
        return text.strip().replaceAll("[.!?。]+$", "");
    }

    private static String variant(String code, String topic, int i) {
        return code + ".smalltalk." + topic + "." + i;
    }

    private static <T> T read(String path, Class<T> type) {
        try (InputStream in = NpcSmallTalk.class.getResourceAsStream(path)) {
            if (in == null) throw new IllegalStateException("없음: " + path);
            return JSON.readValue(in, type);
        } catch (IOException e) {
            throw new IllegalStateException("NPC 스몰토크 데이터를 못 읽음: " + path, e);
        }
    }

    private static <T> T read(String path, TypeReference<T> type) {
        try (InputStream in = NpcSmallTalk.class.getResourceAsStream(path)) {
            if (in == null) throw new IllegalStateException("없음: " + path);
            return JSON.readValue(in, type);
        } catch (IOException e) {
            throw new IllegalStateException("NPC 스몰토크 데이터를 못 읽음: " + path, e);
        }
    }

    private NpcSmallTalk() {
    }
}
