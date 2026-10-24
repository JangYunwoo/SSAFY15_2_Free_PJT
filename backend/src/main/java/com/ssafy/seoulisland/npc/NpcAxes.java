package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 축별 결 (설계 4-1 · 8-4, {@code npc/notes/_shared/axes.json}): 성격 숫자(네 축)를 <b>구체적인 행동 문장</b>으로 바꾼다.
 * LLM 프롬프트에 "너는 ENFP" 같은 유형 이름을 넣으면 8B 모델이 인터넷 밈 말투를 흉내 내므로, 유형 이름 대신 이 문장을 성격 글 끝에 붙인다.
 * 축 세기가 {@code threshold} 보다 약하면(가운데쯤) 그 축은 말하지 않는다. 노트를 쓰는 사람도 같은 파일의 {@code write} 결을 본다.
 * 말버릇(설계 8-3 {@code tic})도 비율을 말로 바꿔 대화 규칙에 넣는다 — 노트도 같은 비율로 쓴다 ({@code NpcNotesTest} 가 잰다).
 */
final class NpcAxes {

    record Pole(String prompt, String write) {
    }

    record Axis(Pole plus, Pole minus, List<String> topics) {
    }

    record Data(double threshold, Map<String, Axis> axes) {
    }

    static final List<String> ORDER = List.of("ei", "sn", "tf", "jp");
    static final Data DATA = read();

    private static Data read() {
        JsonMapper json = JsonMapper.builder().build();
        try (InputStream in = NpcAxes.class.getResourceAsStream("/npc/notes/_shared/axes.json")) {
            if (in == null) {
                throw new IllegalStateException("없음: /npc/notes/_shared/axes.json");
            }
            Map<String, Object> raw = json.readValue(in, new TypeReference<Map<String, Object>>() { });
            raw.remove("_about");
            Data d = json.convertValue(raw, Data.class);
            if (!d.axes().keySet().containsAll(ORDER)) {
                throw new IllegalStateException("axes.json 에 네 축이 다 있어야 함: " + d.axes().keySet());
            }
            return d;
        } catch (IOException e) {
            throw new IllegalStateException("npc/notes/_shared/axes.json 을 읽지 못함", e);
        }
    }

    /** 이 축 값의 결 (약하면 null) */
    static Pole pole(String axis, double value) {
        if (Math.abs(value) < DATA.threshold()) {
            return null;
        }
        Axis a = DATA.axes().get(axis);
        return value > 0 ? a.plus() : a.minus();
    }

    /** 성격 글 끝에 붙는 한 줄: "- 몸에 밴 모습: …" (유형 이름 없이 행동으로) */
    static String habits(NpcPeople.Axes axes) {
        if (axes == null) {
            return "";
        }
        double[] v = { axes.ei(), axes.sn(), axes.tf(), axes.jp() };
        List<String> out = new ArrayList<>();
        for (int i = 0; i < ORDER.size(); i++) {
            Pole p = pole(ORDER.get(i), v[i]);
            if (p != null) {
                out.add(p.prompt());
            }
        }
        return out.isEmpty() ? "" : "- 몸에 밴 모습: " + String.join(" ", out);
    }

    /** 말버릇 규칙 한 줄 (대화 규칙 {@link NpcPersonas#RULES}): 비율을 "열 번에 몇 번"으로 */
    static String ticRule(NpcPeople.Tic tic) {
        if (tic == null || tic.word() == null || tic.word().isBlank() || tic.rate() <= 0) {
            return "말버릇은 아주 가끔만 써.";
        }
        if (tic.rate() < 0.15) {
            return "말버릇 '" + tic.word() + "'은 아주 가끔만(스무 번에 한 번쯤) 써.";
        }
        long n = Math.max(1, Math.round(tic.rate() * 10));
        String where = "start".equals(tic.at()) ? "말 앞에 넣어" : "any".equals(tic.at()) ? "섞어 써" : "말끝에 붙여";
        return "말버릇 '" + tic.word() + "'은 대답 열 번에 " + n + "번쯤만 " + where + ". 매번 쓰지는 마.";
    }

    private NpcAxes() {
    }
}
