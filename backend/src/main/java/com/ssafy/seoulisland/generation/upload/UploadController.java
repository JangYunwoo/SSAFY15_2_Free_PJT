package com.ssafy.seoulisland.generation.upload;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.generation.ScanStatus;
import com.ssafy.seoulisland.generation.upload.UploadDtos.FinalizeResponse;
import com.ssafy.seoulisland.generation.upload.UploadDtos.PresignRequest;
import com.ssafy.seoulisland.generation.upload.UploadDtos.PresignResponse;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.validation.Valid;

/**
 * 생성 입력 이미지 업로드 API (docs/mvp.md §13 MVP 3).
 *
 * <pre>
 * POST /api/v1/uploads/presign            -> 201 업로드 티켓
 * POST /api/v1/uploads/{fileId}/finalize  -> 200 검사 결과
 * </pre>
 *
 * <p>업로더는 세션에서만 나온다. 요청 본문은 {@code playerId} 를 받지 않는다.
 * 남의 파일에 대한 요청은 존재 자체를 숨겨 {@code 404} 로 끊는다.
 */
@RestController
@RequestMapping("/api/v1/uploads")
public class UploadController {

    private final UploadService uploads;

    public UploadController(UploadService uploads) {
        this.uploads = uploads;
    }

    @PostMapping("/presign")
    public ResponseEntity<PresignResponse> presign(
            @CurrentPlayer PlayerPrincipal me,
            @Valid @RequestBody PresignRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(uploads.presign(me.playerId(), request));
    }

    /**
     * 업로드 완료 보고.
     *
     * <p>검사에 걸린 파일은 {@code REJECTED} 로 <b>저장된 뒤</b> {@code 400 UNSUPPORTED_FILE} 로 답한다.
     * 거부 사실을 남겨야 같은 파일로 다시 시도하거나 생성 작업에 끼워 넣는 것을 막을 수 있어서,
     * 예외를 던지기 전에 트랜잭션을 먼저 커밋한다({@link UploadService#finalizeUpload} 가 커밋한 뒤 반환).
     */
    @PostMapping("/{fileId}/finalize")
    public ResponseEntity<FinalizeResponse> finalizeUpload(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID fileId) {
        FinalizeResponse result = uploads.finalizeUpload(me.playerId(), fileId);
        if (result.scanStatus() == ScanStatus.REJECTED) {
            throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_FILE,
                    "이미지 검사를 통과하지 못했습니다: " + result.rejectReason(),
                    "fileId", result.fileId(),
                    "scanStatus", result.scanStatus().name(),
                    "rejectReason", result.rejectReason());
        }
        return ResponseEntity.ok(result);
    }
}
