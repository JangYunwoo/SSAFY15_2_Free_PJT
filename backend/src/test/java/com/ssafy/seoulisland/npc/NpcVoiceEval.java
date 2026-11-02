package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * 성격 구분 지표 (NPC 운영 베타 2단계, docs/qa/npc-eval/README.md "블라인드 평가").
 * <ul>
 *   <li><b>주민 간 유사도</b>: 두 주민 대답 묶음의 글자 3-gram 코사인 유사도 (낮을수록 서로 다르게 말함)</li>
 *   <li><b>자동 블라인드 식별</b>: 이름을 가린 대답 하나가 대표 5명 중 누구 것인지, 그 주민의 노트 · 고정 예시로 만든 글자 3-gram
 *       프로필과 가장 가까운 주민으로 고른다. 평가 대답은 프로필에 넣지 않는다 (외워서 맞히지 않게). 사람 평가를 대신하지 않는 대리 지표다</li>
 *   <li><b>사람 블라인드 평가 키트</b>: 이름을 가린 대화 샘플(blind-{run}.md)과 정답(blind-{run}-key.json)을 따로 쓴다</li>
 * </ul>
 * 이름 · 다른 주민 이름 · 말버릇처럼 바로 답이 되는 낱말은 가린 뒤 잰다 (말씨 · 어휘 · 관심사로만 구분하는지 보려고).
 */
final class NpcVoiceEval {

    private static final JsonMapper JSON = JsonMapper.builder().enable(SerializationFeature.INDENT_OUTPUT).build();

    /** 판정에 쓰는 대답: 대화 질문(q01~q10)에 나온 대사 (부탁 버튼 · 기억 심기 제외) */
    static List<Map<String, Object>> spoken(List<Map<String, Object>> rows) {
        return rows.stream().filter(r -> String.valueOf(r.get("q")).matches("q\\d\\d") && r.get("speech") != null).toList();
    }

    /** 바로 답이 되는 낱말(이름 · 별명 · 말버릇)을 가린다 */
    static String mask(String text) {
        String out = text;
        for (String code : NpcNotes.NPCS) {
            NpcPeople.Person p = NpcPeople.of(code);
            List<String> words = new ArrayList<>(p.aliases());
            words.add(p.name());
            if (p.tic() != null && p.tic().word() != null && !p.tic().word().isBlank()) {
                words.add(p.tic().word());
            }
            words.sort((a, b) -> b.length() - a.length());
            for (String w : words) {
                if (w.length() >= 1) {
                    out = out.replace(w, "○");
                }
            }
        }
        return out;
    }

    static Map<String, Double> grams(String text) {
        Map<String, Double> g = new HashMap<>();
        String t = " " + mask(text).replaceAll("\\s+", " ").strip() + " ";
        for (int i = 0; i + 3 <= t.length(); i++) {
            g.merge(t.substring(i, i + 3), 1.0, Double::sum);
        }
        return g;
    }

    static void add(Map<String, Double> into, Map<String, Double> g) {
        g.forEach((k, v) -> into.merge(k, v, Double::sum));
    }

    static double cosine(Map<String, Double> a, Map<String, Double> b) {
        double dot = 0, na = 0, nb = 0;
        for (var e : a.entrySet()) {
            Double o = b.get(e.getKey());
            if (o != null) {
                dot += e.getValue() * o;
            }
            na += e.getValue() * e.getValue();
        }
        for (double v : b.values()) {
            nb += v * v;
        }
        return na == 0 || nb == 0 ? 0 : dot / Math.sqrt(na * nb);
    }

    /** 주민 프로필: 그 주민의 노트 대답 + 고정 예시 대사 (평가 대답은 안 씀) */
    static Map<String, Double> profile(String code) {
        Map<String, Double> p = new HashMap<>();
        for (NpcNotes.Note n : NpcNotes.all(code)) {
            for (NpcNotes.Reply r : n.replies()) {
                add(p, grams(r.text()));
            }
        }
        NpcPersonas.find(code).ifPresent(persona -> persona.examples().forEach(ex -> add(p, grams(ex.speech()))));
        return p;
    }

    static Map<String, Object> of(List<Map<String, Object>> rows) {
        return of(rows, NpcQualityEval.NPCS);
    }

    static Map<String, Object> of(List<Map<String, Object>> rows, List<String> npcs) {
        List<Map<String, Object>> spoken = spoken(rows);
        Map<String, Map<String, Double>> profiles = new LinkedHashMap<>();
        npcs.forEach(c -> profiles.put(c, profile(c)));
        Map<String, Map<String, Double>> answers = new LinkedHashMap<>();
        npcs.forEach(c -> answers.put(c, new HashMap<>()));
        Map<String, Map<String, Long>> confusion = new LinkedHashMap<>();
        npcs.forEach(c -> confusion.put(c, new LinkedHashMap<>()));
        long right = 0;
        for (Map<String, Object> r : spoken) {
            String truth = String.valueOf(r.get("npc"));
            Map<String, Double> g = grams(String.valueOf(r.get("speech")));
            add(answers.get(truth), g);
            String guess = npcs.stream().max((a, b) -> Double.compare(cosine(g, profiles.get(a)), cosine(g, profiles.get(b)))).orElseThrow();
            confusion.get(truth).merge(guess, 1L, Long::sum);
            if (guess.equals(truth)) {
                right++;
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("blindN", spoken.size());
        out.put("blindAccuracy", spoken.isEmpty() ? 0 : Math.round(right * 1000.0 / spoken.size()) / 10.0);
        out.put("confusion", confusion);
        // 주민 둘씩 대답 묶음 유사도
        Map<String, Double> pairs = new LinkedHashMap<>();
        double sum = 0;
        int n = 0;
        for (int i = 0; i < npcs.size(); i++) {
            for (int j = i + 1; j < npcs.size(); j++) {
                double c = Math.round(cosine(answers.get(npcs.get(i)), answers.get(npcs.get(j))) * 1000) / 1000.0;
                pairs.put(npcs.get(i) + "-" + npcs.get(j), c);
                sum += c;
                n++;
            }
        }
        out.put("similarityAvg", n == 0 ? 0 : Math.round(sum / n * 1000) / 1000.0);
        out.put("similarityMax", pairs.values().stream().mapToDouble(Double::doubleValue).max().orElse(0));
        out.put("similarity", pairs);
        return out;
    }

    @SuppressWarnings("unchecked")
    static String markdown(Map<String, Object> v, Map<String, Object> base) {
        if (v == null) {
            return "";
        }
        StringBuilder b = new StringBuilder("\n## 성격 구분\n\n| 항목 | 값 |").append(base == null ? "" : " 기준선 |")
                .append("\n|---|---|").append(base == null ? "" : "---|").append("\n");
        for (String k : List.of("blindN", "blindAccuracy", "similarityAvg", "similarityMax")) {
            b.append("| ").append(k).append(" | ").append(v.get(k));
            if (base != null) {
                b.append(" | ").append(base.get(k));
            }
            b.append(" |\n");
        }
        List<String> npcs = new ArrayList<>(((Map<String, Object>) v.get("confusion")).keySet());
        b.append("\n자동 블라인드 식별 (행: 실제 · 칸: 고른 주민)\n\n| 실제 | ")
                .append(String.join(" | ", npcs)).append(" |\n|---|").append("---|".repeat(npcs.size())).append("\n");
        ((Map<String, Map<String, Object>>) v.get("confusion")).forEach((truth, row) -> {
            b.append("| ").append(truth);
            npcs.forEach(g -> b.append(" | ").append(row.getOrDefault(g, 0)));
            b.append(" |\n");
        });
        return b.toString();
    }

    /** 사람 블라인드 평가 키트: 1바퀴 대화를 주민마다 묶어 A~E 로 섞고 이름을 가린다. 정답은 따로 */
    @SuppressWarnings("unchecked")
    static void writeBlindKit(Map<String, Object> result, Path outDir) throws IOException {
        String run = String.valueOf(result.get("run"));
        List<Map<String, Object>> rows = spoken((List<Map<String, Object>>) result.get("rows")).stream()
                .filter(r -> ((Number) r.get("round")).intValue() == 1).toList();
        List<String> npcs = new ArrayList<>((List<String>) result.getOrDefault("npcs", NpcQualityEval.NPCS));
        String candidates = npcs.stream().map(c -> {
            NpcPeople.Person p = NpcPeople.of(c);
            String role = p.character() == null || p.character().role() == null ? "" : p.character().role() + ", ";
            return p.name() + "(" + role + p.style() + ")";
        }).collect(java.util.stream.Collectors.joining(" · "));
        Collections.shuffle(npcs, new Random(run.hashCode()));
        Map<String, String> key = new LinkedHashMap<>();
        String last = String.valueOf((char) ('A' + npcs.size() - 1));
        StringBuilder b = new StringBuilder("# 블라인드 평가 — ").append(run).append("\n\n")
                .append("이름을 가린 주민 ").append(npcs.size()).append("명(A~").append(last)
                .append(")의 대화다. 각 묶음이 누구인지 고르고, 1~5점을 매긴다 (README '블라인드 평가').\n")
                .append("후보: ").append(candidates).append("\n");
        for (int i = 0; i < npcs.size(); i++) {
            String label = String.valueOf((char) ('A' + i));
            String code = npcs.get(i);
            key.put(label, code);
            b.append("\n## ").append(label).append("\n\n| 말 | 대답 |\n|---|---|\n");
            rows.stream().filter(r -> code.equals(r.get("npc"))).forEach(r -> b.append("| ").append(cell(r.get("says"))).append(" | ")
                    .append(cell(mask(String.valueOf(r.get("speech"))))).append(" |\n"));
            b.append("\n누구? ____ · 자연스러움 _/5 · 성격 일관성 _/5 · 반복 없음 _/5 · 세계관 일치 _/5\n");
        }
        Files.writeString(outDir.resolve("blind-" + run + ".md"), b.toString());
        Files.writeString(outDir.resolve("blind-" + run + "-key.json"), JSON.writeValueAsString(key));
    }

    private static String cell(Object o) {
        return String.valueOf(o).replace("|", "\\|").replace("\n", " ");
    }

    private NpcVoiceEval() {
    }
}
