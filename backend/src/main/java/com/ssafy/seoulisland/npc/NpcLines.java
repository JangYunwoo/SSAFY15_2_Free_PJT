package com.ssafy.seoulisland.npc;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import tools.jackson.databind.json.JsonMapper;

/**
 * 혼잣말 · 지나가며 인사 묶음 (설계 5-6). 노트의 {@code kind: mutter} (topic {@code mutter.{묶음}}) · {@code kind: passby} 를 화면에 한 번에 내려준다.
 * 화면은 이걸 들고 있다가 LLM · 서버 없이 자기 화면에서만 말풍선을 띄운다 ({@code npcMutter.js}). 노트가 바뀌면 version(내용 해시)이 바뀐다.
 * <pre>{ version, npcs: { rangi: { ei, mutter: { feed_cat: [{ text, when }] }, passby: [{ text, when }] } } }</pre>
 */
final class NpcLines {

    static final Map<String, Object> ALL = build();
    static final String VERSION = (String) ALL.get("version");

    private static Map<String, Object> build() {
        Map<String, Object> npcs = new LinkedHashMap<>();
        for (String code : NpcNotes.NPCS) {
            Map<String, List<Map<String, Object>>> mutter = new LinkedHashMap<>();
            List<Map<String, Object>> passby = new ArrayList<>();
            for (NpcNotes.Note n : NpcNotes.all(code)) {
                if ("mutter".equals(n.kind()) && n.topic().startsWith("mutter.")) {
                    mutter.computeIfAbsent(n.topic().substring("mutter.".length()), k -> new ArrayList<>()).addAll(lines(n));
                } else if ("passby".equals(n.kind())) {
                    passby.addAll(lines(n));
                }
            }
            Map<String, Object> one = new LinkedHashMap<>();
            one.put("ei", NpcPeople.of(code).axes().ei());
            one.put("mutter", mutter);
            one.put("passby", passby);
            npcs.put(code, one);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("version", hash(JsonMapper.builder().build().writeValueAsString(npcs)));
        out.put("npcs", npcs);
        return Map.copyOf(out);
    }

    private static List<Map<String, Object>> lines(NpcNotes.Note n) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (NpcNotes.Reply r : n.replies()) {
            Map<String, List<String>> when = new LinkedHashMap<>();
            if (n.when() != null) {
                when.putAll(n.when());
            }
            if (r.when() != null) {
                when.putAll(r.when());
            }
            Map<String, Object> line = new LinkedHashMap<>();
            line.put("text", r.text());
            if (!when.isEmpty()) {
                line.put("when", when);
            }
            out.add(line);
        }
        return out;
    }

    private static String hash(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))).substring(0, 12);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private NpcLines() {
    }
}
