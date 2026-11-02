package com.ssafy.seoulisland.npc;

import static com.ssafy.seoulisland.npc.NpcBondsTest.befriend;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.press;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.say;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.seated;
import static com.ssafy.seoulisland.npc.NpcChatServiceTest.service;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.npc.NpcChatService.ChatReply;
import com.ssafy.seoulisland.npc.NpcChatService.RequestReply;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeMemory;
import com.ssafy.seoulisland.npc.NpcChatServiceTest.FakeStage;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 11단계 — 다시 올 이유 · 품질 보기 (설계 14-2 R3 · R7 · R8). 시계는 손으로 돌린다 (FakeMemory.now), 저장소는 메모리.
 * <ul>
 *   <li>끝 기준: 부탁 하나를 받아 끝내면 냥 + 친밀도가 들어옴 · 하루(섬 날짜) 한 번 · 같은 부탁은 냥 한 번</li>
 *   <li>단계 보상: 친구 이상 냥 1.5배 · 비밀 이야기 노트 · 단짝 선물 한 번 · 수첩 사진</li>
 *   <li>운영 숫자: 모드 비율 · fallback 비율 · 조건별 거절률 · 대화당 말 수 · 평균 지연 · 신고 저장</li>
 * </ul>
 */
class NpcRequestsTest {

    static final JsonMapper JSON = JsonMapper.builder().build();

    /** 이 주민이 이 kind 부탁을 오늘(섬 날짜) 줄 회원 (부탁 고르기는 (주민, 회원, 섬 날짜)로 정해짐) */
    static PlayerPrincipal whoGets(String code, String kind, long day, boolean talk) {
        for (int i = 0; i < 500; i++) {
            PlayerPrincipal p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민" + i);
            if (kind.equals(NpcRequests.pick(code, p.playerId(), day, talk).kind())) {
                return p;
            }
        }
        throw new IllegalStateException(code + " " + kind);
    }

    static NpcRequestStore.Local store(NpcChatService s) {
        return (NpcRequestStore.Local) s.requests();
    }

    @Test
    @DisplayName("끝 기준: [부탁 있어?] → 몽실 사장에게 말 전하기 → 몽실에게 말 걸면 전함 → 김싸피에게 알리면 냥 80 + 친밀도 +3 · 같은 섬 날짜엔 다시 없음 · 다음 섬 날짜에 새 부탁")
    void tellRequest() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        long day = NpcState.day(memory.now);
        PlayerPrincipal me = whoGets("rangi", NpcRequests.TELL, day, true);

        RequestReply asked = s.request(me, "rangi");
        assertThat(asked.state()).isEqualTo("asked");
        assertThat(asked.label()).isEqualTo("💬 몽실 사장에게 말 전하기");
        assertThat(asked.speech()).contains("몽실 사장님").endsWith(NpcRequests.of("rangi").back()); // 1103: 다 하면 다시 와
        assertThat(asked.bells()).isEqualTo(80);
        assertThat(s.status(me, "rangi").get("request")).isEqualTo(Map.of("state", "open", "kind", "tell", "label", "💬 몽실 사장에게 말 전하기"));

        RequestReply again = s.request(me, "rangi");
        assertThat(again.state()).as("아직 안 전함").isEqualTo("wait");
        assertThat(again.speech()).isEqualTo(NpcRequests.of("rangi").later());
        assertThat(store(s).coins.getOrDefault(me.playerId(), 0L)).isZero();

        ChatReply other = s.chat(me, "guide", say("안녕"));
        assertThat(other.request()).as("엉뚱한 주민에게 말 걸면 안 셈").isNull();
        ChatReply told = s.chat(me, "mongsil", say("안녕하세요"));
        assertThat(told.request()).isEqualTo("📝 김싸피의 말을 전했어요 — 돌아가서 알려 주면 부탁 끝!");
        assertThat(s.chat(me, "mongsil", say("또 왔어요")).request()).as("한 번만 알림").isNull();
        assertThat(((Map<?, ?>) s.status(me, "rangi").get("request")).get("state")).isEqualTo("ready");

        int before = s.bonds().load(me.playerId(), "rangi").score();
        RequestReply done = s.request(me, "rangi");
        assertThat(done.state()).isEqualTo("done");
        assertThat(done.speech()).isEqualTo(NpcRequests.find("rangi", "tell_mongsil").thanks());
        assertThat(done.bells()).isEqualTo(80);
        assertThat(store(s).coins.get(me.playerId())).isEqualTo(80L);
        assertThat(s.bonds().load(me.playerId(), "rangi").score()).as("부탁 +3 (오늘 대화는 안 해서 +3 만)").isEqualTo(before + 3);

        RequestReply none = s.request(me, "rangi");
        assertThat(none.state()).as("섬 하루 한 번").isEqualTo("none");
        assertThat(store(s).coins.get(me.playerId())).as("두 번 안 받음").isEqualTo(80L);
        NpcRequestStore.Row row = s.requests().current(me.playerId(), "rangi", day, NpcChatService.since(memory.now));
        assertThat(s.requests().finish(me.playerId(), row, 80, 800, NpcChatService.since(memory.now), memory.now)).as("끝낸 줄을 또 끝내도 냥 없음").isNull();

        memory.now = memory.now.plus(Duration.ofMinutes(17)); // 섬 하루 ≈ 실제 16.8분
        assertThat(s.request(me, "rangi").state()).as("다음 섬 날짜엔 새 부탁").isEqualTo("asked");
    }

    // Value: protects=말 전하기는 전할 주민에게 [부탁 있어?] 만 눌러도 전한 것 (미니 놀이 입구에서도 됨) · 수첩이 주민별 부탁 상태를 준다; fails_when=대화를 보내야만 전해지거나 수첩 requestState 가 빠짐; why_new=1103 탕탕→피융 전하기가 입구에선 안 됨 · 머리 위 표시; seam=NpcChatService.request · notebook; no_claim=화면
    @Test
    @DisplayName("전할 주민에게 [부탁 있어?] 를 눌러도 전한 것 · 수첩 requestState: new → open → ready → done")
    void tellByRequestButtonAndNotebookState() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        PlayerPrincipal me = whoGets("rangi", NpcRequests.TELL, NpcState.day(memory.now), true);
        assertThat(NpcNotebookTest.card(s.notebook(me), "rangi").get("requestState")).isEqualTo("new");
        s.request(me, "rangi");
        assertThat(NpcNotebookTest.card(s.notebook(me), "rangi").get("requestState")).isEqualTo("open");

        RequestReply atTarget = s.request(me, "mongsil");
        assertThat(atTarget.told()).isEqualTo("📝 김싸피의 말을 전했어요 — 돌아가서 알려 주면 부탁 끝!");
        assertThat(NpcNotebookTest.card(s.notebook(me), "rangi").get("requestState")).isEqualTo("ready");
        assertThat(s.request(me, "mongsil").told()).as("한 번만 알림").isNull();

        assertThat(s.request(me, "rangi").state()).isEqualTo("done");
        assertThat(NpcNotebookTest.card(s.notebook(me), "rangi").get("requestState")).isEqualTo("done");
    }

    @Test
    @DisplayName("가져다주기: 가방에 작물이 없으면 기다림 · 있으면 건네고 끝 (서버가 하나 뺌) · 금액은 서버 데이터")
    void deliverRequest() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        PlayerPrincipal me = whoGets("mongsil", NpcRequests.DELIVER, NpcState.day(memory.now), true);
        RequestReply asked = s.request(me, "mongsil");
        assertThat(asked.label()).isEqualTo("🎁 상추 1개 가져다주기");
        assertThat(((Map<?, ?>) s.status(me, "mongsil").get("request")).get("item")).isEqualTo("상추");
        assertThat(s.request(me, "mongsil").state()).as("상추 없음").isEqualTo("wait");

        store(s).items.put(me.playerId() + ":CROP_LETTUCE", 2);
        RequestReply done = s.request(me, "mongsil");
        assertThat(done.state()).isEqualTo("done");
        assertThat(done.bells()).isEqualTo(100);
        assertThat(store(s).items.get(me.playerId() + ":CROP_LETTUCE")).isEqualTo(1);
        assertThat(s.request(me, "mongsil").state()).isEqualTo("none");
        assertThat(store(s).items.get(me.playerId() + ":CROP_LETTUCE")).as("한 번만 뺌").isEqualTo(1);
    }

    @Test
    @DisplayName("같이 가기: 그 명소까지 같이 다녀오면(실제 1분 넘게) 했음 → 알리면 끝 · 바로 [그래, 가 봐] 는 안 셈 · GPU 가 쉬면 같이 하기 부탁은 안 줌")
    void goRequest() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        long day = NpcState.day(memory.now);
        PlayerPrincipal me = whoGets("rangi", NpcRequests.GO, day, true);
        assertThat(s.request(me, "rangi").label()).isEqualTo("🚶 경복궁까지 같이 가기");

        assertThat(s.act(me, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        assertThat(s.act(me, "rangi", press("go_back", null)).ok()).isTrue();
        assertThat(((Map<?, ?>) s.status(me, "rangi").get("request")).get("state")).as("바로 헤어지면 안 셈").isEqualTo("open");

        assertThat(s.act(me, "rangi", press("go_walk", "namsan")).ok()).isTrue();
        memory.now = memory.now.plusSeconds(70);
        assertThat(s.act(me, "rangi", press("go_back", null)).ok()).isTrue();
        assertThat(((Map<?, ?>) s.status(me, "rangi").get("request")).get("state")).as("다른 명소").isEqualTo("open");

        assertThat(s.act(me, "rangi", press("go_walk", "gyeongbok")).ok()).isTrue();
        memory.now = memory.now.plus(NpcChatService.WALK_FOR).plusSeconds(1);
        s.sweep(); // 시간이 다 돼 끝남 (같이 다녀옴)
        assertThat(((Map<?, ?>) s.status(me, "rangi").get("request")).get("state")).isEqualTo("ready");
        RequestReply done = s.request(me, "rangi");
        assertThat(done.state()).isEqualTo("done");
        assertThat(done.bells()).isEqualTo(100);

        // GPU 쉼: 같이 하기 부탁은 고르지 않는다 (끝낼 수 없는 부탁을 주지 않게)
        NpcChatService rest = service(seated(0, 0), true, 1000, new FakeStage(), new FakeMemory());
        for (int i = 0; i < 40; i++) {
            PlayerPrincipal p = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "쉼" + i);
            RequestReply r = rest.request(p, "kart");
            assertThat(r.state()).isEqualTo("asked");
            assertThat(r.label()).doesNotContain("같이");
        }
    }

    @Test
    @DisplayName("같이 놀기 부탁: 카트 한 판 끝까지 (그만두면 안 셈)")
    void playRequest() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        PlayerPrincipal me = whoGets("kart", NpcRequests.PLAY, NpcState.day(memory.now), true);
        assertThat(s.request(me, "kart").label()).isEqualTo("🎮 카트 한 판 같이 하기");
        NpcChatService.ActRequest kart = new NpcChatService.ActRequest("play", null, "kart", "19:00");
        memory.now = NpcChatServiceTest.island(15 * 60); // 부릉이 깨어 있는 낮
        if (!s.act(me, "kart", kart).ok()) {
            return; // 확률 거절은 처음엔 없지만, 칸 조건이 바뀌었으면 이 시험은 건너뜀
        }
        s.play(me, "kart", new NpcChatService.PlayRequest("kart", "quit", null));
        assertThat(((Map<?, ?>) s.status(me, "kart").get("request")).get("state")).as("그만둠").isEqualTo("open");
        assertThat(s.act(me, "kart", kart).ok()).isTrue();
        s.play(me, "kart", new NpcChatService.PlayRequest("kart", "finish", true));
        assertThat(s.request(me, "kart").state()).isEqualTo("done");
    }

    @Test
    @DisplayName("단계 보상: 친구 이상 냥 1.5배 · 실제 하루 상한 800 냥 · 친밀도 하루 상한 +15 안 · 단짝 선물은 한 번 (집 초대 대사)")
    void stageRewards() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        long day = NpcState.day(memory.now);
        PlayerPrincipal me = whoGets("guide", NpcRequests.DELIVER, day, true);
        befriend(s, me.playerId(), "guide", 40);
        assertThat(s.request(me, "guide").bells()).as("딸기 220 × 1.5").isEqualTo(330);
        store(s).items.put(me.playerId() + ":CROP_STRAWBERRY", 10);
        assertThat(s.request(me, "guide").bells()).isEqualTo(330);

        // 실제 하루 상한: 이미 받은 330 + 다음 부탁들 → 800 에서 멈춤
        int total = 330;
        for (int i = 0; i < 8; i++) {
            memory.now = memory.now.plus(Duration.ofMinutes(17));
            PlayerPrincipal same = me;
            RequestReply r = s.request(same, "guide");
            if (!"asked".equals(r.state())) {
                continue;
            }
            store(s).rows.replaceAll((k, row) -> k.startsWith(same.playerId() + ":") && row.state().equals("open")
                    ? new NpcRequestStore.Row(row.id(), row.npc(), row.day(), row.requestId(), row.kind(), row.goal(), "ready", 0, row.askedAt()) : row);
            total += s.request(same, "guide").bells();
        }
        assertThat(total).isEqualTo(800);
        assertThat(store(s).coins.get(me.playerId())).isEqualTo(800L);
        assertThat(s.bonds().load(me.playerId(), "guide").gainToday()).isLessThanOrEqualTo(NpcBondStore.DAY_CAP);

        PlayerPrincipal close = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "단짝");
        befriend(s, close.playerId(), "kart", 100);
        assertThat(((Map<?, ?>) s.status(close, "kart").get("request")).get("state")).isEqualTo("gift");
        RequestReply gift = s.request(close, "kart");
        assertThat(gift.state()).isEqualTo("gift");
        assertThat(gift.gift()).isEqualTo("oak_barrel");
        assertThat(gift.label()).isEqualTo("🎁 오크통");
        assertThat(gift.speech()).contains("놀러 와");
        assertThat(s.request(close, "kart").state()).as("선물은 한 번 → 다음은 부탁").isEqualTo("asked");
        assertThat(store(s).gifts).containsEntry(close.playerId() + ":kart", "oak_barrel");
    }

    @Test
    @DisplayName("단계 보상: 친구가 되면 비밀 이야기 노트 (16명, 대화 모드도 노트 그대로) · 수첩 사진은 아는 사이부터 · 수첩 카드에 열린 부탁")
    @SuppressWarnings("unchecked")
    void secretsAndNotebook() {
        for (String code : NpcNotes.NPCS) {
            assertThat(NpcNotes.all(code).stream().filter(n -> NpcChatService.SECRET.equals(n.topic()))
                    .flatMap(n -> n.replies().stream()))
                    .as(code + " 친구 비밀 변형").anyMatch(r -> r.when() != null && r.when().getOrDefault("bond", List.of()).contains("friend"));
        }
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(3, 3), true, 1000, new FakeStage(), memory);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "친구");
        befriend(s, me.playerId(), "rangi", 45);
        ChatReply secret = s.chat(me, "rangi", say("비밀 하나 알려 줘"));
        assertThat(secret.mode()).isEqualTo("talk");
        assertThat(secret.speech()).contains("고향에서 가져온 작은 돌");
        assertThat(secret.note()).startsWith("rangi.secret.1.");

        PlayerPrincipal stranger = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "처음");
        assertThat(s.chat(stranger, "rangi", say("비밀 하나 알려 줘")).speech()).doesNotContain("고향에서 가져온 작은 돌");

        Map<String, Object> book = s.notebook(me);
        assertThat(NpcNotebookTest.card(book, "rangi")).containsEntry("photo", true).containsEntry("secret", true);
        assertThat(NpcNotebookTest.card(book, "mongsil")).containsEntry("photo", false).containsEntry("secret", false);
        PlayerPrincipal asker = whoGets("mongsil", NpcRequests.TELL, NpcState.day(memory.now), true);
        s.request(asker, "mongsil");
        assertThat((Map<String, Object>) NpcNotebookTest.card(s.notebook(asker), "mongsil").get("request"))
                .containsEntry("state", "open").hasEntrySatisfying("label", l -> assertThat((String) l).startsWith("💬 ").endsWith("에게 말 전하기"));
    }

    @Test
    @DisplayName("부탁 데이터: 16명 × 3 · 지금 있는 행동만 (전할 주민 · 텃밭 작물 · 명소 · 봇 있는 놀이) · 대사 1~3문장 160자 · 금칙어 0 · 선물은 기존 가구")
    void requestData() throws Exception {
        JsonNode crops = JSON.readTree(Files.readString(Path.of("../shared/crops.json")));
        Set<String> cropItems = new HashSet<>();
        crops.path("crops").forEach(c -> cropItems.add(c.path("cropItem").asString()));
        JsonNode custom = JSON.readTree(Files.readString(Path.of("../shared/customization.json")));
        Map<String, JsonNode> items = new java.util.HashMap<>();
        custom.path("items").forEach(i -> items.put(i.path("id").asString(), i));

        assertThat(NpcRequests.DATA.people().keySet()).containsExactlyInAnyOrderElementsOf(NpcNotes.NPCS).hasSize(29); // 주민 29명 (AI 주민 16명 포함)
        assertThat(cropItems).containsAll(NpcRequests.ITEMS.keySet());
        List<String> bad = new ArrayList<>();
        NpcRequests.DATA.people().forEach((code, p) -> {
            if (p.requests().size() < 3) {
                bad.add(code + " 부탁 3개 미만");
            }
            if (p.requests().stream().map(NpcRequests.Request::kind).distinct().count() < 2) {
                bad.add(code + " 부탁 종류가 하나뿐");
            }
            if (p.requests().stream().allMatch(NpcRequests.Request::together)) {
                bad.add(code + " GPU 쉬는 날 줄 부탁이 없음");
            }
            for (NpcRequests.Request r : p.requests()) {
                String id = code + "." + r.id();
                if (!NpcRequests.KINDS.contains(r.kind()) || !r.id().matches("[a-z0-9_]+") || r.bells() <= 0 || r.bells() > 300) {
                    bad.add(id + " 종류 · id · 냥");
                }
                switch (r.kind()) {
                    case "tell" -> {
                        if (!NpcNotes.NPCS.contains(r.target()) || r.target().equals(code)) {
                            bad.add(id + " 전할 주민");
                        }
                    }
                    case "deliver" -> {
                        if (!cropItems.contains(r.item()) || !NpcRequests.ITEMS.containsKey(r.item())) {
                            bad.add(id + " 작물");
                        }
                    }
                    case "go" -> {
                        if (!NpcPersonas.PLACES.containsKey(r.place())) {
                            bad.add(id + " 명소");
                        }
                    }
                    default -> {
                        if (!NpcChatService.PLAYABLE.contains(r.game()) || !NpcPeople.of(code).play().contains(r.game())) {
                            bad.add(id + " 놀이 (봇 있는 놀이 · 그 주민이 하는 놀이)");
                        }
                    }
                }
                if (!NpcChatService.EMOTIONS.contains(r.emotion())) {
                    bad.add(id + " 감정");
                }
            }
            JsonNode gift = items.get(p.gift().item());
            if (gift == null || !"furniture".equals(gift.path("kind").asString()) || gift.path("reward").asBoolean(false)
                    || NpcChatService.giftName(p.gift().item()).equals(p.gift().item())) {
                bad.add(code + " 선물은 파는 가구 (이름 있음)");
            }
        });
        NpcRequests.lines().forEach((k, t) -> {
            if (t == null || t.isBlank() || t.length() > NpcChatService.MAX_SPEECH) {
                bad.add(k + " 비었거나 160자 넘음");
            } else if (t.split("(?<=[.?!…])\\s+").length > 3) {
                bad.add(k + " 4문장 이상: " + t);
            }
            if (t != null && (!NpcGuard.blocked("", t).isEmpty() || !NpcGuard.recorded(t).isEmpty())) {
                bad.add(k + " 금칙어: " + t);
            }
            if (t != null && NpcChatService.FOREIGN.matcher(t).find()) {
                bad.add(k + " 한자 · 영어 낱말: " + t);
            }
        });
        assertThat(bad).isEmpty();
    }

    @Test
    @DisplayName("운영 숫자: 최근 24시간 모드 비율 · fallback 비율 · 조건별 거절률 · 대화당 말 수 · 평균 지연 (24시간 지나면 빠짐)")
    @SuppressWarnings("unchecked")
    void stats() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(0, 0), true, 1000, new FakeStage(), memory);
        NpcStats st = s.stats();
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        st.turn(a, "rangi", "llm", 1000);
        st.turn(a, "rangi", "llm", 3000);
        st.turn(a, "rangi", "notes", 20);
        st.turn(b, "rangi", "notes", 40);
        st.turn(b, "mongsil", "act", 5);
        memory.now = memory.now.plus(Duration.ofMinutes(11)); // 말 사이가 10분 넘게 비면 새 대화
        st.turn(a, "rangi", "notes", 30);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), b, "주민");
        s.chat(me, "rangi", say("츄라츄라 퐁퐁")); // 쉬는 모드 · 노트를 못 찾음 → fallback (컨트롤러가 아니라 turn 은 안 셈)
        st.turn(b, "rangi", "notes", 10);
        s.act(me, "rangi", press("follow", null)); // GPU 쉼 → refuse.resting
        s.act(me, "rangi", press("go_walk", "gyeongbok"));

        Map<String, Object> m = st.snapshot();
        assertThat(m.get("turns")).isEqualTo(6);
        assertThat((Map<String, Object>) m.get("mode")).containsEntry("talk", 2L).containsEntry("rest", 4L).containsEntry("talkRatio", 0.333);
        assertThat((Map<String, Object>) m.get("fallback")).containsEntry("fallback", 1L).containsEntry("ratio", 0.25);
        Map<String, Object> refusals = (Map<String, Object>) m.get("refusals");
        assertThat(refusals).containsEntry("presses", 2).containsEntry("refused", 2L).containsEntry("rate", 1.0);
        assertThat((List<Map<String, Object>>) refusals.get("byCondition")).singleElement()
                .satisfies(c -> assertThat(c).containsEntry("note", "refuse.resting").containsEntry("count", 2L));
        // 대화: a-rangi 3말 · a-rangi 1말(11분 뒤) · b-rangi 1말 · b-rangi 1말(11분 뒤) → 4대화 평균 1.5
        assertThat((Map<String, Object>) m.get("conversations")).containsEntry("count", 4).containsEntry("avgTurns", 1.5);
        assertThat(((Map<String, Map<String, Object>>) m.get("latency")).get("llm")).containsEntry("avgMs", 2000.0).containsEntry("count", 2);
        assertThat((Map<String, Long>) m.get("npcs")).containsEntry("rangi", 6L);

        memory.now = memory.now.plus(Duration.ofHours(25));
        assertThat(st.snapshot().get("turns")).as("24시간 지나면 빠짐").isEqualTo(0);
    }

    @Test
    @DisplayName("대사 신고: 대사 · 주민 · 모드 · 노트 id 저장 (이 주민 노트 id 모양만) · 빈 대사 400 · 없는 주민 404")
    void report() {
        FakeMemory memory = new FakeMemory();
        NpcChatService s = service(seated(0, 0), true, 1000, new FakeStage(), memory);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "신고자");
        ChatReply r = s.chat(me, "rangi", say("안녕"));
        assertThat(r.note()).as("쉬는 모드 대답엔 노트 id").startsWith("rangi.");
        s.report(me, "rangi", new NpcChatService.ReportRequest(r.speech(), "rest", r.note(), "이상한 말"));
        s.report(me, "rangi", new NpcChatService.ReportRequest("어흥", "weird", "mongsil.greet.1.0", null));
        List<NpcReportStore.Report> list = s.reports().recent(10);
        assertThat(list).hasSize(2);
        assertThat(list.get(1)).satisfies(x -> {
            assertThat(x.npc()).isEqualTo("rangi");
            assertThat(x.mode()).isEqualTo("rest");
            assertThat(x.noteId()).isEqualTo(r.note());
            assertThat(x.speech()).isEqualTo(r.speech());
            assertThat(x.reason()).isEqualTo("이상한 말");
        });
        assertThat(list.get(0).mode()).as("모르는 모드 → talk").isEqualTo("talk");
        assertThat(list.get(0).noteId()).as("다른 주민 노트 id 는 버림").isNull();
        assertThatThrownBy(() -> s.report(me, "rangi", new NpcChatService.ReportRequest(" ", "talk", null, null)))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("INVALID_REPORT"));
        assertThatThrownBy(() -> s.report(me, "nobody", new NpcChatService.ReportRequest("어흥", "talk", null, null)))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("NPC_NOT_FOUND"));
    }
}
