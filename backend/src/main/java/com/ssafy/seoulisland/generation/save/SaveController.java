package com.ssafy.seoulisland.generation.save;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.generation.save.SaveDtos.SaveResponse;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 생성 결과 저장 = 결제 (docs/mvp.md:790).
 *
 * <pre>
 * POST /api/v1/generation-jobs/{jobId}/save   (Idempotency-Key 필수)  -> 201
 * </pre>
 *
 * <p>요청 본문이 없다. 가격·소유자·템플릿 버전은 서버가 정하고, 클라이언트가 보내는 값은
 * 아무것도 신뢰하지 않는다.
 */
@RestController
@RequestMapping("/api/v1/generation-jobs")
public class SaveController {

    private static final int KEY_MAX = 100;

    private final SaveService save;
    private final AnalyticsRecorder analytics;

    public SaveController(SaveService save, AnalyticsRecorder analytics) {
        this.save = save;
        this.analytics = analytics;
    }

    /**
     * 분석 기록은 저장 트랜잭션 밖인 여기서 한다. 실패는 트랜잭션이 롤백되므로 안에서 남기면
     * 함께 사라지고, 성공은 {@link SaveService#save} 가 돌아온 시점에 이미 커밋돼 있다.
     * 같은 키 재전송은 중복 방지 키가 같아 한 번만 남는다.
     */
    @PostMapping("/{jobId}/save")
    public ResponseEntity<SaveResponse> save(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID jobId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
        String key = requireKey(idempotencyKey);
        long startedAt = System.nanoTime();
        analytics.saveStarted(me.playerId(), jobId, key);
        SaveResponse response;
        try {
            response = save.save(me.playerId(), jobId, key);
        } catch (RuntimeException e) {
            analytics.saveFailed(me.playerId(), jobId, key, e, elapsedMs(startedAt));
            throw e;
        }
        analytics.saved(me.playerId(), jobId, elapsedMs(startedAt));
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    private static long elapsedMs(long startedAt) {
        return (System.nanoTime() - startedAt) / 1_000_000L;
    }

    /**
     * 멱등성 키는 선택이 아니다.
     *
     * <p>키가 없으면 네트워크 재시도와 새 구매를 구분할 방법이 없어 코인이 두 번 빠진다.
     * 빠뜨린 요청은 받지 않는다 (docs/mvp.md:739).
     */
    private static String requireKey(String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                    "Idempotency-Key 헤더가 필요합니다.");
        }
        String key = idempotencyKey.trim();
        if (key.length() > KEY_MAX) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                    "Idempotency-Key 는 %d자 이내여야 합니다.".formatted(KEY_MAX));
        }
        return key;
    }
}
