package com.ssafy.seoulisland;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import com.ssafy.seoulisland.global.error.ApiException;
import com.ssafy.seoulisland.player.JsonText;
import com.ssafy.seoulisland.player.Player;
import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;
import com.ssafy.seoulisland.player.PlayerRepository;
import com.ssafy.seoulisland.player.PlayerService;
import com.ssafy.seoulisland.property.PlayerProperty;
import com.ssafy.seoulisland.property.PlayerPropertyRepository;
import com.ssafy.seoulisland.property.LegacyPropertyService;
import com.ssafy.seoulisland.shop.PlayerItemRepository;
import com.ssafy.seoulisland.shop.ShopService;

class PropertyServiceUnitTest {
    @Test
    void 시작_집은_무료이고_정원집은_실제_벨을_한번만_차감한다() {
        Player player = new Player("tester", "{}");
        ReflectionTestUtils.setField(player, "id", 1L);
        player.earn(2000);
        PlayerRepository playerRepository = mock(PlayerRepository.class);
        PlayerService players = mock(PlayerService.class);
        PlayerPropertyRepository properties = mock(PlayerPropertyRepository.class);
        JsonText json = mock(JsonText.class);
        List<PlayerProperty> owned = new ArrayList<>();
        when(playerRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(player));
        when(properties.findByPlayerId(1L)).thenAnswer(call -> new ArrayList<>(owned));
        when(properties.findByPlayerIdAndPropertyId(any(), any())).thenAnswer(call ->
                owned.stream().filter(property -> property.getPropertyId().equals(call.getArgument(1))).findFirst());
        when(properties.save(any(PlayerProperty.class))).thenAnswer(call -> {
            PlayerProperty property = call.getArgument(0);
            owned.add(property);
            return property;
        });
        when(json.readList(any())).thenReturn(List.of());
        when(players.toResponse(player)).thenAnswer(call -> new PlayerResponse(1L, "tester", Map.of(),
                player.getCoins(), Map.of(), Map.of(), Map.of(), Map.of(), List.of()));
        LegacyPropertyService service = new LegacyPropertyService(playerRepository, players, properties,
                mock(PlayerItemRepository.class), mock(ShopService.class), json);

        assertEquals(List.of("sunny"), service.get(1L).owned());
        assertEquals(2000, player.getCoins());
        assertEquals(List.of("sunny", "garden"), service.buyProperty(1L, "garden").owned());
        assertEquals(100, player.getCoins());
        assertThrows(ApiException.class, () -> service.buyProperty(1L, "garden"));
        assertEquals(100, player.getCoins());
    }
}
