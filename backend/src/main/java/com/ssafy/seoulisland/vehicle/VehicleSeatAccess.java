package com.ssafy.seoulisland.vehicle;

import java.util.Arrays;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Independent of AI generation admission. Empty allowlist fails closed. */
@Component
public class VehicleSeatAccess {
    private final boolean enabled;
    private final Set<String> players;
    @Value("${app.vehicle-seat.public-enabled:false}") private boolean publicEnabled;

    public VehicleSeatAccess(@Value("${app.vehicle-seat.enabled:false}") boolean enabled,
            @Value("${app.vehicle-seat.player-ids:}") String players) {
        this.enabled = enabled;
        this.players = Arrays.stream(players.split(",")).map(String::trim).collect(Collectors.toSet());
    }

    public boolean allows(UUID player) {
        return enabled && player != null && (publicEnabled || players.contains(player.toString()));
    }
}
