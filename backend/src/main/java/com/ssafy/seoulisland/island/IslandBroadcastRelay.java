package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** {@link IslandBroadcast} 를 커밋된 뒤 섬의 모두에게 보낸다. 트랜잭션 밖에서 발행하면(스케줄러) 바로 보낸다. */
@Component
class IslandBroadcastRelay {

    private final Island island;

    IslandBroadcastRelay(Island island) {
        this.island = island;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    void onBroadcast(IslandBroadcast b) {
        island.announce(b.message());
    }
}
