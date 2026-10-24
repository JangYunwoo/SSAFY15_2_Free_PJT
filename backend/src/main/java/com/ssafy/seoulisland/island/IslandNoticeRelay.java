package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * {@link IslandNotice} 를 <b>커밋된 뒤</b> 받는 회원에게 섬 WebSocket 으로 보낸다.
 *
 * <p>커밋 전에 보내면 롤백된 메시지·메일이 상대 폰에 남을 수 있다. 섬 전송이 실패해도 저장 결과에는 영향이 없다.
 * 트랜잭션 밖에서 발행하면(스케줄러 등) 바로 보낸다.
 */
@Component
class IslandNoticeRelay {

    private final Island island;

    IslandNoticeRelay(Island island) {
        this.island = island;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    void onNotice(IslandNotice notice) {
        island.tell(notice.to(), notice.message());
    }

    /** 친구를 끊으면 같이 타기도 끝 (커밋 뒤에만: 롤백된 끊기로 내리지 않게) */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    void onFriendRemoved(IslandFriendRemoved event) {
        island.friendRemoved(event.a(), event.b());
    }
}
