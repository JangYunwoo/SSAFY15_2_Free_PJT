package com.ssafy.seoulisland.island;

import java.util.UUID;

/** Nonblocking observer of poses accepted by the island movement guard. */
public interface IslandDrivingObserver {
    void moved(UUID player, double x, double z, double heading, boolean driving, long at);
}
