package com.ssafy.seoulisland.property;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandListener;

/**
 * 📮 방명록 도착 메일을 언제 보낼지: 받은 사람이 섬에 있으면 방명록이 커밋된 뒤 바로, 없으면 다음에 섬에 들어올 때 ({@link HomeGuestbookService#deliver}).
 *
 * <p>섬 입장 알림은 Island 를 잠근 채로 오므로 DB 일은 다른 스레드에서 한다 ({@link IslandListener} 주의).
 */
@Component
class HomeGuestbookMail implements IslandListener {
    private static final Logger log = LoggerFactory.getLogger(HomeGuestbookMail.class);

    private final HomeGuestbookService guestbook;
    private final Island island;

    HomeGuestbookMail(HomeGuestbookService guestbook, Island island) {
        this.guestbook = guestbook; this.island = island;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    void onPosted(HomeGuestbookService.Posted posted) {
        if (island.onlineMembers().contains(posted.owner())) deliver(posted.owner());
    }

    @Override
    public void memberJoined(UUID playerId) {
        Thread.ofVirtual().name("guestbook-mail").start(() -> deliver(playerId));
    }

    private void deliver(UUID owner) {
        try {
            guestbook.deliver(owner);
        } catch (RuntimeException e) {
            log.warn("방명록 메일을 보내지 못함 (다음 접속 때 다시): {}", e.getClass().getSimpleName());
        }
    }
}
