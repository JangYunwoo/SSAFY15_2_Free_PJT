package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 3단계: npc_memories 를 실제 PostgreSQL 로 — 플레이어 · 주민마다 따로, 재로그인 · 서버 재시작 뒤에도 같은 기억, 최근 5개만 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.npc.enabled=true",
        "app.npc.ollama-url=http://127.0.0.1:9",
        "app.npc.timeout=2s"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcMemoryIsolationDbTest {

    @Autowired
    NpcMemories memories;
    @Autowired
    JdbcClient db;
    @LocalServerPort
    int port;

    static UUID playerOf(ApiClient api, String cookie) {
        return UUID.fromString((String) api.send("GET", "/api/v1/me", null, cookie).child("player").get("id"));
    }

    @Test
    @DisplayName("같은 플레이어 · 같은 주민은 기억 · 같은 플레이어 다른 주민 · 다른 플레이어 같은 주민은 따로")
    void 분리() {
        ApiClient api = new ApiClient(port);
        UUID a = playerOf(api, api.newSession()), b = playerOf(api, api.newSession());
        memories.remember(a, "rangi", "강아지 이름이 토토루미라고 했음");
        memories.remember(b, "rangi", "고양이 이름이 보라뭉치라고 했음");
        memories.remember(a, "kpop", "햄스터 이름이 깜냥이별이라고 했음");

        assertThat(memories.load(a, "rangi").facts()).containsExactly("강아지 이름이 토토루미라고 했음");
        assertThat(memories.load(b, "rangi").facts()).containsExactly("고양이 이름이 보라뭉치라고 했음");
        assertThat(memories.load(a, "kpop").facts()).containsExactly("햄스터 이름이 깜냥이별이라고 했음");
        assertThat(memories.load(b, "kpop").facts()).isEmpty();
    }

    @Autowired
    NpcBonds bonds;
    @Autowired
    NpcKnownFacts facts;

    @Test
    @DisplayName("6인방 (4번 작업 5단계): 두 유저의 기억 · 호감도 · 수첩이 같은 주민(seoa)에서도 안 섞임")
    void 여섯_분리() {
        ApiClient api = new ApiClient(port);
        UUID a = playerOf(api, api.newSession()), b = playerOf(api, api.newSession());
        memories.remember(a, "seoa", "야근이 많다고 했음");
        bonds.record(a, "seoa", java.util.List.of("talk", "liked", "recall"), 1);
        facts.learn(a, "seoa", java.util.List.of("seoa.home"));

        assertThat(memories.load(b, "seoa").facts()).isEmpty();
        assertThat(bonds.load(b, "seoa")).isEqualTo(NpcBondStore.Bond.NONE);
        assertThat(bonds.stages(b)).doesNotContainKey("seoa");
        assertThat(facts.known(b)).doesNotContainKey("seoa");
        assertThat(memories.load(a, "seoa").facts()).containsExactly("야근이 많다고 했음");
        assertThat(bonds.load(a, "seoa").score()).isEqualTo(11);
    }

    @Test
    @DisplayName("재로그인 · 서버 재시작(새 저장소 객체) 뒤에도 같은 기억 · 같은 사실은 한 번 · 최근 5개만")
    void 재로그인_재시작() {
        ApiClient api = new ApiClient(port);
        String uid = UUID.randomUUID().toString().substring(0, 8), loginId = "m" + uid;
        api.send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", "testpassword1", "nickname", uid), null);
        String first = api.send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
        UUID me = playerOf(api, first);
        memories.remember(me, "fish", "새벽 낚시를 좋아한다고 했음");
        memories.remember(me, "fish", "새벽 낚시를 좋아한다고 했음");

        // 다른 창에서 새로 로그인 (새 세션)
        String second = new ApiClient(port).send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "testpassword1"), null).cookie();
        assertThat(second).isNotNull().isNotEqualTo(first);
        var again = api.send("GET", "/api/v1/me", null, second);
        assertThat(again.status()).as(String.valueOf(again.body())).isEqualTo(200);
        assertThat(playerOf(api, second)).isEqualTo(me);
        NpcMemories restarted = new NpcMemories(db); // 서버 메모리에 기대지 않는다
        assertThat(restarted.load(me, "fish").facts()).containsExactly("새벽 낚시를 좋아한다고 했음");

        for (int i = 1; i <= 7; i++) {
            restarted.remember(me, "fish", "사실 " + i);
        }
        assertThat(restarted.load(me, "fish").facts()).hasSize(NpcMemoryStore.MAX_FACTS).containsExactly("사실 3", "사실 4", "사실 5", "사실 6", "사실 7");
    }

    @Test
    @DisplayName("대화 API 로: 개인정보가 든 말은 기억 행에 남지 않는다 (Ollama 가 꺼져 쉬는 모드여도 · 대화 모드여도)")
    void 개인정보_API() {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        UUID me = playerOf(api, cookie);
        api.send("POST", "/api/v1/npcs/rangi/chat", Map.of("message", "내 전화번호 010-1234-5678 기억해", "history", java.util.List.of()), cookie);
        String facts = db.sql("SELECT coalesce(string_agg(facts, '|'), '') FROM npc_memories WHERE player_id = ?").param(me).query(String.class).single();
        assertThat(facts).doesNotContain("010", "1234", "5678");
    }
}
