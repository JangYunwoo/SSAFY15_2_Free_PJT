package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/**
 * 실제 유저 닉네임과 비슷한 느낌의 한글 닉네임 만들기 (2026-11-07).
 *
 * <p>사람(에이전트 · 관리자 제외) 닉네임에서 글자 이어지기(앞 글자 → 다음 글자, 2차 · 1차 마르코프를 섞음)와 길이 · 숫자 붙이는 비율을 배워서
 * 새 이름을 뽑고, 서로 다른 이름의 앞 · 뒤 덩어리를 이어 붙이기도 한다. 실제 유저 이름을 베끼거나 흉내 내지 않게:
 * <ul>
 *   <li>있는 닉네임과 같거나 비슷한 글자(AgentIdentity.key)로 같으면 버림</li>
 *   <li>사람 닉네임과 한 글자만 다르면(편집 거리 1 이하) 버림 — 사칭처럼 보이지 않게</li>
 *   <li>사람 닉네임을 통째로 · 또는 4글자 이상 덩어리를 그대로 쓰면 버림</li>
 *   <li>금칙어 · 브랜드 · 운영자 이름, 그릴 수 없는 글자는 버림</li>
 * </ul>
 * 배울 이름이 20개보다 적으면 null 을 돌려주고, 부르는 쪽이 기존 규칙 이름(AgentIdentity.nickname)을 쓴다.
 */
public final class AgentNicknameModel {

    static final int MIN_NAMES = 20;
    static final char START = '^', END = '$';

    private final Map<String, Map<Character, Integer>> next = new HashMap<>();
    /** 1차(앞 한 글자만 보는) 이어지기: 2차만 쓰면 있는 이름을 그대로 되뽑기 쉬워서 섞는다 */
    private final Map<String, Map<Character, Integer>> next1 = new HashMap<>();
    private final List<Integer> lengths = new ArrayList<>();
    /** 사람 이름의 앞 · 뒤 덩어리 (예: 고등어|구이) — 서로 다른 이름의 앞과 뒤를 이어 붙인다 */
    private final List<String> heads = new ArrayList<>(), tails = new ArrayList<>();
    private final List<String> humans;
    private final double digitRate;

    private AgentNicknameModel(List<String> humans) {
        this.humans = humans;
        int digits = 0;
        for (String n : humans) {
            String core = n.replaceAll("[0-9]+$", "");
            if (!core.equals(n)) digits++;
            if (core.isEmpty() || !core.matches("[가-힣]+")) continue; // 한글 이름만 글자 이어지기를 배운다
            lengths.add(core.length());
            if (core.length() >= 3) {
                int cut = core.length() / 2 + (core.length() % 2);
                heads.add(core.substring(0, Math.min(cut, core.length() - 1)));
                tails.add(core.substring(Math.min(cut, core.length() - 1)));
            } else {
                heads.add(core);
                tails.add(core);
            }
            String s = "" + START + START + core + END;
            for (int i = 2; i < s.length(); i++) {
                next.computeIfAbsent(s.substring(i - 2, i), k -> new HashMap<>()).merge(s.charAt(i), 1, Integer::sum);
                next1.computeIfAbsent(s.substring(i - 1, i), k -> new HashMap<>()).merge(s.charAt(i), 1, Integer::sum);
            }
        }
        this.digitRate = humans.isEmpty() ? 0 : (double) digits / humans.size();
    }

    /** 사람 닉네임으로 배운다. 한글 이름이 20개보다 적으면 null */
    public static AgentNicknameModel train(List<String> humanNicknames) {
        List<String> clean = humanNicknames.stream().filter(n -> n != null && !n.isBlank()).map(String::strip).distinct().toList();
        AgentNicknameModel m = new AgentNicknameModel(clean);
        return m.lengths.size() >= MIN_NAMES ? m : null;
    }

    /** 새 닉네임 하나. taken: 이미 쓰는 이름의 AgentIdentity.key. 못 만들면 null */
    public String generate(Random rng, Set<String> taken) {
        for (int attempt = 0; attempt < 300; attempt++) {
            int want = lengths.get(rng.nextInt(lengths.size()));
            String core = rng.nextBoolean() ? walk(rng, Math.max(2, Math.min(6, want)))
                    : heads.get(rng.nextInt(heads.size())) + tails.get(rng.nextInt(tails.size()));
            if (core == null || core.length() < 2) continue;
            String name = core;
            // 숫자 꼬리는 붙이지 않는다 (2026-11-07 터미널 2): 사람 이름의 숫자 비율은 digitRate 로 집계만 한다
            if (name.length() > 8) continue;
            if (acceptable(name, taken)) return name;
        }
        return null;
    }

    /** 사람 닉네임 중 숫자를 붙인 비율 (집계만, 생성에는 쓰지 않는다) */
    double digitRate() {
        return digitRate;
    }

    private String walk(Random rng, int target) {
        StringBuilder out = new StringBuilder();
        String state = "" + START + START;
        while (out.length() < 8) {
            Map<Character, Integer> options = rng.nextDouble() < 0.4 ? next1.get(state.substring(1)) : next.get(state);
            if (options == null) options = next.get(state);
            if (options == null || options.isEmpty()) break;
            // 원하는 길이에 가까워지면 끝내는 쪽으로, 짧으면 이어 가는 쪽으로 기운다
            Map<Character, Integer> weighted = new HashMap<>(options);
            if (weighted.containsKey(END)) {
                int w = weighted.get(END);
                weighted.put(END, out.length() < target ? Math.max(0, w / 4) : w * 4);
            }
            int total = weighted.values().stream().mapToInt(Integer::intValue).sum();
            if (total <= 0) break;
            int r = rng.nextInt(total);
            char picked = END;
            for (Map.Entry<Character, Integer> e : weighted.entrySet()) {
                r -= e.getValue();
                if (r < 0) { picked = e.getKey(); break; }
            }
            if (picked == END) return out.toString();
            out.append(picked);
            state = "" + state.charAt(1) + picked;
        }
        return out.length() >= 2 ? out.toString() : null;
    }

    boolean acceptable(String name, Set<String> taken) {
        if (!AgentIdentity.DISPLAYABLE.matcher(name).matches() || AgentIdentity.banned(name) != null) return false;
        String core = name.replaceAll("[0-9]+$", "");
        // 숫자만 다른 이름(바다 · 바다11)도 같은 이름으로 본다
        if (taken.contains(AgentIdentity.key(name)) || taken.contains(AgentIdentity.key(core)) || taken.contains("core:" + AgentIdentity.key(core))) return false;
        for (String h : humans) {
            String hc = h.replaceAll("[0-9]+$", "");
            if (hc.equals(core) || editDistance(hc, core) <= 1) return false;
            // 실제 유저 이름의 4글자 이상 덩어리(또는 그 이름의 절반 넘는 덩어리)를 그대로 쓰면 그 사람처럼 보인다
            int common = longestCommon(hc, core);
            if (common >= 4 || (hc.length() >= 3 && common >= hc.length())) return false;
        }
        return true;
    }

    /** 만든 이름을 쓰는 것으로 표시 (숫자 뺀 이름도) */
    public static void markTaken(Set<String> taken, String name) {
        taken.add(AgentIdentity.key(name));
        taken.add("core:" + AgentIdentity.key(name.replaceAll("[0-9]+$", "")));
    }

    static int longestCommon(String a, String b) {
        int best = 0;
        int[][] d = new int[a.length() + 1][b.length() + 1];
        for (int i = 1; i <= a.length(); i++)
            for (int j = 1; j <= b.length(); j++)
                if (a.charAt(i - 1) == b.charAt(j - 1)) best = Math.max(best, d[i][j] = d[i - 1][j - 1] + 1);
        return best;
    }

    static int editDistance(String a, String b) {
        int[] prev = new int[b.length() + 1], cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= b.length(); j++)
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
            int[] t = prev; prev = cur; cur = t;
        }
        return prev[b.length()];
    }
}
