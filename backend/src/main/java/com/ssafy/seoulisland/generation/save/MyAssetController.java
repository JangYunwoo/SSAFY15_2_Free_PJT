package com.ssafy.seoulisland.generation.save;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.asset.AssetFile;
import com.ssafy.seoulisland.asset.AssetFileRole;
import com.ssafy.seoulisland.asset.AssetType;
import com.ssafy.seoulisland.asset.OwnedAsset;
import com.ssafy.seoulisland.generation.save.SaveDtos.ActiveVehicleDetail;
import com.ssafy.seoulisland.generation.save.SaveDtos.ActiveVehicleRequest;
import com.ssafy.seoulisland.generation.save.SaveDtos.ActiveVehicleResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.AssetListResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.VehicleTemplateRef;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import com.ssafy.seoulisland.vehicle.PlayerVehicleSelectionRepository;
import com.ssafy.seoulisland.world.WorldRepository;

import jakarta.validation.Valid;

/**
 * 내 자산과 월드별 활성 차량.
 *
 * <pre>
 * GET /api/v1/me/assets?type=VEHICLE&cursor=&size=20 -> 200 내 차 목록 (커서 페이지)
 * GET /api/v1/me/worlds/{worldId}/active-vehicle      -> 200 지금 타는 차 (없으면 필드가 null)
 * PUT /api/v1/me/worlds/{worldId}/active-vehicle      -> 200 활성 차량 지정
 * DELETE /api/v1/me/assets/{assetId}                  -> 204 내 차 지우기 (환불 없음 · 기본 차는 422)
 * </pre>
 *
 * <p>목록은 저장 키 대신 수명 짧은 signed URL 만 내보낸다.
 */
@RestController
@RequestMapping("/api/v1/me")
public class MyAssetController {

    private final SaveService save;
    private final ObjectStorage storage;
    private final StorageProperties storageProperties;
    private final WorldRepository worlds;
    private final PlayerVehicleSelectionRepository selections;

    public MyAssetController(SaveService save, ObjectStorage storage, StorageProperties storageProperties,
            WorldRepository worlds, PlayerVehicleSelectionRepository selections) {
        this.save = save;
        this.storage = storage;
        this.storageProperties = storageProperties;
        this.worlds = worlds;
        this.selections = selections;
    }

    @GetMapping("/assets")
    public ResponseEntity<AssetListResponse> assets(
            @CurrentPlayer PlayerPrincipal me,
            @RequestParam(name = "type", defaultValue = "VEHICLE") AssetType type,
            @RequestParam(name = "cursor", required = false) String cursor,
            @RequestParam(name = "size", defaultValue = "" + SaveService.ASSET_PAGE_DEFAULT) int size) {
        // 차가 쌓이면 한 번에 다 주는 응답이 커지고 항목마다 signed URL 서명 비용이 든다.
        // (created_at, id) 커서로 끊어 준다. size 는 1~50 으로 자른다.
        return ResponseEntity.ok(save.listAssets(
                me.playerId(), type, cursor, size, storage, storageProperties.previewUrlTtl()));
    }

    /** 내 차 지우기. 돈은 돌려주지 않는다 (화면이 먼저 확인을 받는다) */
    @DeleteMapping("/assets/{assetId}")
    public ResponseEntity<Void> deleteAsset(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID assetId) {
        save.deleteVehicle(me.playerId(), assetId);
        return ResponseEntity.noContent().build();
    }

    /**
     * 지금 이 월드에서 타는 차.
     *
     * <p>게임이 월드에 들어갈 때 한 번 부른다. GLB 주소와 성능값을 함께 주는 이유는,
     * 차를 세워 두기 전에 둘 다 있어야 하기 때문이다. 나눠서 주면 클라이언트가
     * 모양만 먼저 받아 기본 성능으로 달리는 어정쩡한 순간이 생긴다.
     *
     * <p>고른 차가 없어도 200 이다. "아직 안 골랐다"는 오류가 아니라 정상 상태다.
     */
    @GetMapping("/worlds/{worldId}/active-vehicle")
    @Transactional(readOnly = true)
    public ResponseEntity<ActiveVehicleDetail> currentVehicle(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID worldId) {
        worlds.findById(worldId).orElseThrow(ApiV1Exception::notFound);
        // 거래로 차가 다른 주민에게 넘어갔으면 이전 소유자의 선택은 무시한다 (6/12 차량 거래).
        return ResponseEntity.ok(selections.findByPlayerIdAndWorldId(me.playerId(), worldId)
                .filter(selection -> selection.getVehicleAsset().isOwnedBy(me.playerId()))
                // 예전 무료 기본 차를 골라 둔 채면 "아직 안 골랐다" 와 같다 (기본 차는 이제 없다 — 매장에서 산 차만)
                .filter(selection -> !save.isFreeBaseVehicle(selection.getVehicleAsset().getId()))
                .map(selection -> save.describeActiveVehicle(
                        selection, storage, storageProperties.previewUrlTtl()))
                .orElseGet(() -> ActiveVehicleDetail.none(worldId)));
    }

    /**
     * 월드별 활성 차량 지정.
     *
     * <p>월드마다 한 대만 둔다. 같은 월드에 다시 지정하면 바꿔 끼운다
     * (`uq_player_vehicle_selection`, ON CONFLICT upsert).
     */
    @PutMapping("/worlds/{worldId}/active-vehicle")
    @Transactional
    public ResponseEntity<ActiveVehicleResponse> activeVehicle(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID worldId,
            @Valid @RequestBody ActiveVehicleRequest request) {
        worlds.findById(worldId).orElseThrow(ApiV1Exception::notFound);
        OwnedAsset vehicle = save.requireUsableVehicle(me.playerId(), request.vehicleAssetId());
        if (save.isFreeBaseVehicle(vehicle.getId()))
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "기본 차는 이제 탈 수 없어요. 자동차 매장에서 차를 사 주세요.", "reason", "BASE_VEHICLE_RETIRED");

        Instant now = Instant.now();
        // 동시에 두 번 골라도(더블 클릭·창 두 개) 한 줄만 남고 500 이 나지 않게 upsert 한다.
        selections.upsert(me.playerId(), worldId, vehicle.getId(), now);

        return ResponseEntity.ok(new ActiveVehicleResponse(worldId, vehicle.getId(), now,
                save.appearanceKind(vehicle.getId()),
                save.activeCustomization(me.playerId(), vehicle.getId())));
    }

}
