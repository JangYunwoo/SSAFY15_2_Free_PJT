package com.ssafy.seoulisland.customization;

import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.customization.CustomizationDtos.ActivateRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.ActivateResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.ArtifactRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.ArtifactResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.CloneRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.CreateRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationPage;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.DecalRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.DecalResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.PatchRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.TemplateResponse;
import com.ssafy.seoulisland.customization.IdempotentOperations.Result;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.StoryAccessGate;

import tools.jackson.databind.JsonNode;

/**
 * 차량 꾸미기 API (docs/api/vehicle-customization-api.md §2~§4).
 *
 * <pre>
 * POST   /api/v1/me/base-vehicle                                 -> 201 | 200 기준 차량 (Idempotency-Key)
 * GET    /api/v1/vehicles/{vehicleAssetId}/template              -> 200 템플릿 manifest + stock decal
 * GET    /api/v1/vehicles/{vehicleAssetId}/customizations        -> 200 preset 목록 (처음이면 기본 preset 생성)
 * PUT    /api/v1/vehicles/{vehicleAssetId}/active-customization  -> 200 장착 preset 변경
 * POST   /api/v1/customizations                                  -> 201 생성 (Idempotency-Key)
 * GET    /api/v1/customizations/{id}                             -> 200
 * PATCH  /api/v1/customizations/{id}                             -> 200 (본문 version)
 * DELETE /api/v1/customizations/{id}?version=                    -> 204
 * POST   /api/v1/customizations/{id}/clone                       -> 201 (Idempotency-Key)
 * PUT    /api/v1/customizations/{id}/artifacts/{side}            -> 200 cache PNG 연결
 * POST   /api/v1/customization-decals                            -> 201 | 200 decal derivative
 * </pre>
 *
 * <p>인증·CSRF·빈도 제한은 {@code /api/v1/**} 공통 규칙을 그대로 따른다 (generation-jobs 와 같다).
 */
@RestController("vehicleCustomizationController")
public class CustomizationController {

    private final CustomizationService customizations;
    private final CustomizationFileService files;
    private final StoryAccessGate storyGate;
    /** 무료 기본 차 지급. 기본 차는 주지 않는다 (자동차 매장에서 산다) — 운영 기본 꺼짐, 예전 테스트 픽스처용으로만 켠다 */
    private final boolean baseGrantEnabled;

    public CustomizationController(CustomizationService customizations, CustomizationFileService files,
            StoryAccessGate storyGate, @Value("${app.vehicle.base-grant-enabled:false}") boolean baseGrantEnabled) {
        this.customizations = customizations;
        this.files = files;
        this.storyGate = storyGate;
        this.baseGrantEnabled = baseGrantEnabled;
    }

    @PostMapping("/api/v1/me/base-vehicle")
    public ResponseEntity<JsonNode> baseVehicle(
            @CurrentPlayer PlayerPrincipal me,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
        if (!baseGrantEnabled) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "기본 차는 주지 않아요. 자동차 매장에서 사 주세요.", "reason", "BASE_VEHICLE_DISCONTINUED");
        }
        storyGate.requireGarage(me.playerId()); // 메인 스토리 2단계 '첫 자동차' 두 발 레이스 전에는 기본 차를 주지 않는다
        return respond(customizations.grantBaseVehicle(me.playerId(), idempotencyKey));
    }

    @GetMapping("/api/v1/vehicles/{vehicleAssetId}/template")
    public TemplateResponse template(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID vehicleAssetId) {
        return customizations.template(me.playerId(), vehicleAssetId);
    }

    @GetMapping("/api/v1/vehicles/{vehicleAssetId}/customizations")
    public CustomizationPage list(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID vehicleAssetId,
            @RequestParam(name = "cursor", required = false) String cursor,
            @RequestParam(name = "size", required = false) Integer size) {
        return customizations.list(me.playerId(), vehicleAssetId, cursor, size);
    }

    @PutMapping("/api/v1/vehicles/{vehicleAssetId}/active-customization")
    public ActivateResponse activate(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID vehicleAssetId,
            @RequestBody ActivateRequest request) {
        return customizations.activate(me.playerId(), vehicleAssetId, request);
    }

    @PostMapping("/api/v1/customizations")
    public ResponseEntity<JsonNode> create(
            @CurrentPlayer PlayerPrincipal me,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody CreateRequest request) {
        IdempotentOperations.requireKey(idempotencyKey);
        return respond(customizations.create(me.playerId(), idempotencyKey, request));
    }

    @GetMapping("/api/v1/customizations/{customizationId}")
    public CustomizationResponse get(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID customizationId) {
        return customizations.get(me.playerId(), customizationId);
    }

    @PatchMapping("/api/v1/customizations/{customizationId}")
    public CustomizationResponse patch(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID customizationId,
            @RequestBody PatchRequest request) {
        return customizations.patch(me.playerId(), customizationId, request);
    }

    /** 11단계: 저장 기록 (버전마다 바꿀 수 없는 snapshot, 새 버전부터) */
    @GetMapping("/api/v1/customizations/{customizationId}/versions")
    public java.util.Map<String, Object> versions(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID customizationId) {
        return java.util.Map.of("items", customizations.versions(me.playerId(), customizationId));
    }

    @DeleteMapping("/api/v1/customizations/{customizationId}")
    public ResponseEntity<Void> delete(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID customizationId,
            @RequestParam(name = "version", required = false) Long version) {
        customizations.delete(me.playerId(), customizationId, version);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/api/v1/customizations/{customizationId}/clone")
    public ResponseEntity<JsonNode> clone(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID customizationId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody(required = false) CloneRequest request) {
        IdempotentOperations.requireKey(idempotencyKey);
        return respond(customizations.clone(me.playerId(), customizationId, idempotencyKey, request));
    }

    @PutMapping("/api/v1/customizations/{customizationId}/artifacts/{side}")
    public ArtifactResponse artifact(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID customizationId,
            @PathVariable String side,
            @RequestBody ArtifactRequest request) {
        return files.putArtifact(me.playerId(), customizationId, side, request);
    }

    @PostMapping("/api/v1/customization-decals")
    public ResponseEntity<DecalResponse> decal(@CurrentPlayer PlayerPrincipal me, @RequestBody DecalRequest request) {
        if (request == null || request.fileId() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "fileId 를 입력해 주세요.");
        }
        CustomizationFileService.DecalResult result = files.createDecal(me.playerId(), request.fileId());
        return ResponseEntity.status(result.created() ? 201 : 200).body(result.body());
    }

    private static ResponseEntity<JsonNode> respond(Result result) {
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
