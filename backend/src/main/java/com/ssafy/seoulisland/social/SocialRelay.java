package com.ssafy.seoulisland.social;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.social.SocialService.Notify;

/**
 * 친구 신청 · 메시지가 <b>커밋된 뒤</b> 받는 사람에게 섬 WebSocket 으로 알린다.
 *
 * <p>커밋 전에 알리면 롤백된 메시지가 상대 폰에 남을 수 있다. 섬 전송이 실패해도 저장 결과에는 영향이 없다.
 */
@Component
class SocialRelay {

    private final Island island;

    SocialRelay(Island island) {
        this.island = island;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onNotify(Notify event) {
        island.tell(event.to(), event.message());
    }
}
