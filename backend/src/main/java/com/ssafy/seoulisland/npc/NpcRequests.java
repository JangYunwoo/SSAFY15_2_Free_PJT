package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonProperty;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * 주민 부탁 · 단계 보상 데이터 ({@code npc/requests.json}, 설계 14-2 11단계 R3 "다시 올 이유").
 *
 * <p>주민마다 섬 하루 한 번 작은 부탁. 지금 있는 행동으로만 끝낼 수 있다:
 * <ul>
 *   <li>{@code tell} 찾아가 전하기 — target 주민에게 말을 걸면 됨 (대화 모드 · 쉬는 모드 둘 다)</li>
 *   <li>{@code deliver} 가져다주기 — 텃밭 작물(item) 하나, 끝낼 때 서버가 가방에서 뺀다</li>
 *   <li>{@code go} 같이 가기 — 그 주민과 place 명소까지 동행을 끝냄 (같이 하기라 대화 모드만)</li>
 *   <li>{@code play} 같이 놀기 — 그 주민과 game 한 판을 끝까지 (대화 모드만)</li>
 * </ul>
 * 냥은 데이터의 bells 를 서버만 쓴다 (화면이 금액을 보내지 않음) · 친구 이상 {@code friendBoost} 배 · 실제 하루 {@code dayCap} 냥까지.
 * 단짝이 되면 선물 한 번 ({@code gift}: 기존 꾸미기 가구 아이템) + 집 초대 대사.
 */
final class NpcRequests {

    static final String TELL = "tell", DELIVER = "deliver", GO = "go", PLAY = "play";
    static final List<String> KINDS = List.of(TELL, DELIVER, GO, PLAY);
    /** 가져다주기에 쓰는 텃밭 작물 (shared/crops.json 의 cropItem) → 이름 */
    static final Map<String, String> ITEMS = Map.of("CROP_LETTUCE", "상추", "CROP_TOMATO", "토마토", "CROP_STRAWBERRY", "딸기");

    /**
     * 부탁 하나.
     *
     * @param id     주민 안에서 쓰는 이름 (전체 id 는 {@code {주민}.{id}})
     * @param target tell: 말을 전할 주민 code
     * @param item   deliver: 작물 아이템 code
     * @param place  go: 명소 id ({@link NpcPersonas#PLACES})
     * @param game   play: 놀이 id ({@link NpcChatService#PLAYABLE})
     * @param bells  들어주면 받는 냥 (친구 이상 1.5배 전)
     */
    record Request(String id, String kind, String target, String item, String place, String game, int bells, String emotion,
            String ask, String thanks) {

        /** kind 마다 무엇을 하면 되는지 (tell 주민 · deliver 아이템 · go 명소 · play 놀이) — 저장소의 target 칸 */
        String goal() {
            return switch (kind) {
                case TELL -> target;
                case DELIVER -> item;
                case GO -> place;
                default -> game;
            };
        }

        /** 같이 하기라 GPU 대화 모드에서만 끝낼 수 있나 */
        boolean together() {
            return GO.equals(kind) || PLAY.equals(kind);
        }
    }

    /** 단짝 선물: item 꾸미기 아이템 id (shared/customization.json 가구) · line 선물 + 집 초대 대사 */
    record Gift(String item, String emotion, String line) {
    }

    /** back: 새 부탁 대사 끝에 붙는 "다 하면 나한테 다시 와" 한 줄 (1103, 주민 말투) — 없으면 부탁 대사만 */
    record Person(List<Request> requests, String later, String none, Gift gift, String back) {
        /** 새 부탁 대사: 부탁 + 돌아오라는 한 줄 (부탁 대사가 이미 '다시' 오라고 하면 그대로) */
        String ask(Request r) {
            return back == null || back.isBlank() || r.ask().contains("다시") ? r.ask() : r.ask() + " " + back;
        }
    }

    /** about: 파일 설명 ({@code _about}) */
    record Data(@JsonProperty("_about") String about, int dayCap, double friendBoost, Map<String, Person> people) {
    }

    static final Data DATA = load();

    private static Data load() {
        try (InputStream in = NpcRequests.class.getResourceAsStream("/npc/requests.json")) {
            if (in == null) {
                throw new IllegalStateException("없음: /npc/requests.json");
            }
            return JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build().readValue(new String(in.readAllBytes(), StandardCharsets.UTF_8), Data.class);
        } catch (IOException e) {
            throw new IllegalStateException("주민 부탁 데이터를 읽지 못함", e);
        }
    }

    /** 이 주민 데이터 (없으면 null) */
    static Person of(String code) {
        return DATA.people().get(code);
    }

    /** 이 주민의 부탁 (id 는 짧은 이름) — 없으면 null */
    static Request find(String code, String id) {
        Person p = of(code);
        return p == null ? null : p.requests().stream().filter(r -> r.id().equals(id)).findFirst().orElse(null);
    }

    /**
     * 오늘 부탁 고르기: 같은 (주민, 회원, 섬 날짜)면 늘 같은 부탁. 대화 모드가 아니면(GPU 쉼) 같이 하기 부탁은 빼고 고른다
     * (끝낼 수 없는 부탁을 주지 않게). 고를 게 없으면 null
     */
    static Request pick(String code, UUID player, long day, boolean talkMode) {
        Person p = of(code);
        if (p == null) {
            return null;
        }
        List<Request> can = p.requests().stream().filter(r -> talkMode || !r.together()).toList();
        if (can.isEmpty()) {
            return null;
        }
        int h = (code + ":" + player + ":" + day).hashCode();
        return can.get(Math.floorMod(h, can.size()));
    }

    /** 받을 냥: 친구 이상이면 {@code friendBoost} 배 (설계 14-2 11단계 단계 보상) */
    static int reward(Request r, String bond) {
        boolean friend = "friend".equals(bond) || "close".equals(bond);
        return (int) Math.round(r.bells() * (friend ? DATA.friendBoost() : 1.0));
    }

    /** 화면 한 줄 (캐릭터 밖 안내 말): "💬 몽실 사장에게 말 전하기" */
    static String label(Request r) {
        return switch (r.kind()) {
            case TELL -> "💬 " + NpcPeople.of(r.target()).name() + "에게 말 전하기";
            case DELIVER -> "🎁 " + ITEMS.getOrDefault(r.item(), r.item()) + " 1개 가져다주기";
            case GO -> "🚶 " + NpcPersonas.PLACES.getOrDefault(r.place(), r.place()) + "까지 같이 가기";
            default -> "🎮 " + NpcIntent.GAME_NAMES.getOrDefault(r.game(), r.game()) + " 한 판 같이 하기";
        };
    }

    /** 모든 주민의 모든 대사 (검사 · 검수 도구용): "{주민}.{칸}" → 대사 */
    static Map<String, String> lines() {
        Map<String, String> out = new LinkedHashMap<>();
        DATA.people().forEach((code, p) -> {
            for (Request r : p.requests()) {
                out.put(code + "." + r.id() + ".ask", r.ask());
                out.put(code + "." + r.id() + ".thanks", r.thanks());
            }
            out.put(code + ".later", p.later());
            out.put(code + ".none", p.none());
            out.put(code + ".gift", p.gift().line());
        });
        return out;
    }

    private NpcRequests() {
    }
}
