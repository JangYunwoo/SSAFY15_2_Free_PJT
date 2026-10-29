package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;

class BattlePracticeServiceTest {
    final JsonMapper mapper=new JsonMapper();
    final BattleStore store=mock(BattleStore.class);
    final BattleService service=new BattleService(store,mapper);
    PlayerPrincipal player(){var p=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"tester");when(store.bank(p.playerId())).thenReturn(mapper.readTree("{}"));return p;}
    BattleMatch practice(PlayerPrincipal p){var json=mapper.valueToTree(service.practice(p,null));return service.room(UUID.fromString(json.path("id").asText()));}
    @Test void practiceRoomsNeverAppearInPublicQueueAndEachHumanGetsTheirOwnBots(){
        var a=practice(player());var b=practice(player());assertThat(a.id).isNotEqualTo(b.id);assertThat(service.list()).isEmpty();
        var human=player();var joined=mapper.valueToTree(service.queue(human,null));var normal=service.room(UUID.fromString(joined.path("id").asText()));
        assertThat(normal.practice).isFalse();assertThat(normal.players).hasSize(1);assertThat(normal.canStart()).isFalse();assertThat(service.list()).hasSize(1);
    }
    @Test void practiceAutoStartsOnlyAfterHumanConnectsAndNeverWritesMatchOrResults(){
        var p=player();var r=practice(p);service.tick();assertThat(r.phase).isEqualTo("waiting");
        r.attach(p.playerId(),"test",System.currentTimeMillis());service.tick();assertThat(r.phase).isEqualTo("countdown");
        r.phase="finished";r.finishedAt=System.currentTimeMillis();service.tick();
        assertThat(service.recorded).contains(r.id);verify(store,never()).startedSnapshot(any());verify(store,never()).finishedSnapshot(any());
    }
    @Test void leavingTheOnlyHumanStopsAndRemovesPracticeRoom(){
        var p=player();var r=practice(p);service.leave(p.playerId(),r.id);service.tick();
        assertThat(service.rooms).doesNotContainKey(r.id);assertThat(service.membership).doesNotContainKey(p.playerId());verify(store,never()).startedSnapshot(any());
    }
}
