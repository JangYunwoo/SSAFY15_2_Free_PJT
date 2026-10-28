package com.ssafy.seoulisland.island;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.identity.auth.AuthService.NicknameChanged;

/**
 * 닉네임 변경이 <b>커밋된 뒤</b> 섬에 알린다 → 이름표 · 채팅 이름이 다시 접속하지 않아도 바로 바뀐다.
 *
 * <p>커밋 전에 알리면 롤백된(중복 · 냥 부족) 이름이 다른 주민 화면에 남을 수 있다. 섬 전송이 실패해도 저장 결과에는 영향이 없다.
 */
@Component
class IslandNicknameRelay {

    private final Island island;

    IslandNicknameRelay(Island island) {
        this.island = island;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onNicknameChanged(NicknameChanged event) {
        island.renamed(event.playerId(), event.nickname());
    }
}
