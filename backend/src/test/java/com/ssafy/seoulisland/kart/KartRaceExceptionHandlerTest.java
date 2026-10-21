package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.transaction.CannotCreateTransactionException;

/** 일시적인 DB 장애는 500 이 아니라 503 RACE_SAVE_UNAVAILABLE(retryable) 이다. */
class KartRaceExceptionHandlerTest {
    final KartRaceExceptionHandler handler = new KartRaceExceptionHandler();

    @Test
    void 일시_장애는_503_재시도_가능() {
        for (Exception e : new Exception[] {new CannotAcquireLockException("lock"), new QueryTimeoutException("slow"),
                new CannotCreateTransactionException("no connection")}) {
            var res = handler.unavailable(e);
            assertThat(res.getStatusCode().value()).isEqualTo(503);
            assertThat(res.getBody().code()).isEqualTo("RACE_SAVE_UNAVAILABLE");
            assertThat(res.getBody().retryable()).isTrue();
            assertThat(res.getBody().fieldErrors()).isNull();
        }
    }

    @Test
    void 업무_오류는_그대로_상태와_코드() {
        var res = handler.business(KartRaceException.conflict());
        assertThat(res.getStatusCode().value()).isEqualTo(409);
        assertThat(res.getBody().code()).isEqualTo("IDEMPOTENCY_CONFLICT");
        assertThat(res.getBody().message()).isEqualTo("race identity already has a different payload");
    }
}
