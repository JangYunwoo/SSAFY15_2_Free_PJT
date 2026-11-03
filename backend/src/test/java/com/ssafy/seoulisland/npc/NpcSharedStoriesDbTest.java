package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcSharedStoriesDbTest {
    @Autowired NpcSharedStories stories;
    @Autowired JdbcClient db;
    @LocalServerPort int port;

    @Test
    void consentDeleteOffAndReportIsolationRoundTrip() {
        ApiClient api = new ApiClient(port);
        UUID a = NpcMemoryIsolationDbTest.playerOf(api, api.newSession());
        UUID b = NpcMemoryIsolationDbTest.playerOf(api, api.newSession());
        var pending = stories.ask("rangi", a, "hobby", "낚시");
        assertThat(pending.consent()).isEqualTo(NpcSharedStoryStore.PENDING);
        stories.decide(pending.id(), a, true);
        assertThat(stories.mine(a)).singleElement().satisfies(x -> assertThat(x.subject()).isEqualTo("낚시"));
        String nickname = db.sql("SELECT nickname FROM players WHERE id=?").param(a).query(String.class).single();
        assertThat(stories.mentioned("rangi", b, nickname + " 알아?", 1)).hasSize(1);
        db.sql("INSERT INTO player_reports(reporter_player_id,target_player_id,type,description) VALUES(?,?,'OTHER','S10 test')")
                .params(a, b).update();
        assertThat(stories.mentioned("rangi", b, nickname + " 알아?", 1)).as("A가 신고한 B에게는 A 이야기를 하지 않음").isEmpty();
        stories.allOff(a);
        assertThat(stories.mine(a)).singleElement().satisfies(x -> assertThat(x.consent()).isEqualTo(NpcSharedStoryStore.OFF));
        assertThat(stories.delete(b, pending.id())).isFalse();
        assertThat(stories.delete(a, pending.id())).isTrue();
    }
}
