package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import tools.jackson.databind.json.JsonMapper;

class VehicleSeatChatTest {
    final JsonMapper json=JsonMapper.builder().build();
    final VehicleAppearanceService seats=mock(VehicleAppearanceService.class);
    final NpcThinkBridge brain=mock(NpcThinkBridge.class);
    final UUID player=UUID.randomUUID(), asset=UUID.randomUUID();
    final VehicleSeatChat service=new VehicleSeatChat(seats,brain,json,true,"qwen3:8b",12000);
    tools.jackson.databind.JsonNode body(String id) { return json.readTree("{\"requestId\":\""+id+"\",\"text\":\"조금 높여줘\",\"current\":null,\"selected\":null}"); }
    void answer(String output) { when(brain.seat(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(output,null)); }
    @Test void validatesClosedSchemaZeroAndInvalidNumbers() {
        for(String valid:List.of("{\"type\":\"yaw\",\"value\":0,\"relative\":false}","{\"type\":\"position\",\"value\":[0,0,0]}","{\"type\":\"reset\"}")) assertThat(VehicleSeatCommand.validate(json.readTree(valid))).isNotNull();
        for(String invalid:List.of("{}","{\"type\":\"shell\"}","{\"type\":\"undo\",\"vehicleId\":\"other\"}","{\"type\":\"yaw\",\"value\":0}","{\"type\":\"move\",\"axis\":\"x\",\"value\":1e999}","{\"type\":\"scale\",\"value\":0,\"relative\":false}")) assertThatThrownBy(()->VehicleSeatCommand.validate(json.readTree(invalid))).isInstanceOf(ApiV1Exception.class);
    }
    @Test void bindsTargetDeduplicatesAndNeverSaves() {
        answer("{\"type\":\"move\",\"axis\":\"y\",\"value\":0.05}");
        var first=service.interpret(player,asset,body("request_123"));
        assertThat(first.get("vehicleAssetId")).isEqualTo(asset);
        assertThat(service.interpret(player,asset,body("request_123"))).isEqualTo(first);
        verify(brain,times(1)).seat(anyList(),anyMap(),any());
        verify(seats,times(2)).readSeat(player,asset); verifyNoMoreInteractions(seats);
        assertThatThrownBy(()->service.interpret(player,UUID.randomUUID(),body("request_123"))).isInstanceOf(ApiV1Exception.class);
    }
    @Test void permissionPrecedesModelEvenOnReplay() {
        when(seats.readSeat(player,asset)).thenThrow(ApiV1Exception.of(ErrorCode.NOT_OWNER));
        assertThatThrownBy(()->service.interpret(player,asset,body("request_123"))).isInstanceOf(ApiV1Exception.class);
        verifyNoInteractions(brain);
    }
    @Test void inputLimitsOfflineAndBadModelOutput() {
        for(String raw:List.of("{}","[]",body("request_123").toString().replace("조금 높여줘","x".repeat(401)),body("request_123").toString().replace("\"current\":null","\"current\":{}"))) assertThatThrownBy(()->service.interpret(player,asset,json.readTree(raw))).isInstanceOf(ApiV1Exception.class);
        when(brain.seat(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(null,"MODEL_TIMEOUT"));
        assertThat(service.interpret(player,asset,body("request_123")).get("reason")).isEqualTo("MODEL_TIMEOUT");
        for(String output:List.of("not JSON","{\"type\":\"undo\"} {}","{\"type\":\"undo\",\"sql\":\"bad\"}","{\"type\":\"select\"}","{\"type\":\"yaw\",\"value\":1e999,\"relative\":true}")) {
            answer(output); assertThatThrownBy(()->service.interpret(player,asset,body("request_"+UUID.randomUUID()))).isInstanceOf(ApiV1Exception.class);
        }
    }
    @Test void frequencyIsBoundedAndFlagFailsClosed() {
        answer("{\"type\":\"undo\"}");
        for(int i=0;i<10;i++) service.interpret(player,asset,body("request_"+i));
        assertThatThrownBy(()->service.interpret(player,asset,body("request_more"))).isInstanceOf(ApiV1Exception.class);
        assertThatThrownBy(()->new VehicleSeatChat(seats,brain,json,false,"qwen3:8b",12000).interpret(player,asset,body("request_off"))).isInstanceOf(ApiV1Exception.class);
    }

    @Test void concurrentRequestsCannotStartSecondModelCall() throws Exception {
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        when(brain.seat(anyList(),anyMap(),any())).thenAnswer(call->{
            entered.countDown();
            if(!release.await(3,java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("probe timed out");
            return new NpcThinkBridge.PlanReply("{\"type\":\"undo\"}",null);
        });
        var first=java.util.concurrent.CompletableFuture.supplyAsync(()->service.interpret(player,asset,body("request_first")));
        assertThat(entered.await(2,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        try { assertThatThrownBy(()->service.interpret(player,asset,body("request_second"))).isInstanceOf(ApiV1Exception.class); }
        finally { release.countDown(); }
        assertThat(first.get(2,java.util.concurrent.TimeUnit.SECONDS).get("status")).isEqualTo("ok");
        verify(brain,times(1)).seat(anyList(),anyMap(),any());
    }
}
