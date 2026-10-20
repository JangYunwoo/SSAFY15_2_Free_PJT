package com.ssafy.seoulisland.generation.save;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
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
import com.ssafy.seoulisland.generation.save.SaveDtos.AssetItem;
import com.ssafy.seoulisland.generation.save.SaveDtos.AssetListResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.VehicleTemplateRef;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import com.ssafy.seoulisland.vehicle.PlayerVehicleSelection;
import com.ssafy.seoulisland.vehicle.PlayerVehicleSelectionRepository;
import com.ssafy.seoulisland.world.World;
import com.ssafy.seoulisland.world.WorldRepository;

import jakarta.validation.Valid;

/**
 * 내 자산과 월드별 활성 차량.
 *
 * <pre>
 * GET /api/v1/me/assets?type=VEHICLE                  -> 200 내 차 목록
 * GET /api/v1/me/worlds/{worldId}/active-vehicle      -> 200 지금 타는 차 (없으면 필드가 null)
 * PUT /api/v1/me/worlds/{worldId}/active-vehicle      -> 200 활성 차량 지정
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
    private final GamePlayerRepository players;
    private final PlayerVehicleSelectionRepository selections;

    public MyAssetController(SaveService save, ObjectStorage storage, StorageProperties storageProperties,
            WorldRepository worlds, GamePlayerRepository players,
            PlayerVehicleSelectionRepository selections) {
        this.save = save;
        this.storage = storage;
        this.storageProperties = storageProperties;
        this.worlds = worlds;
        this.players = players;
        this.selections = selections;
    }

    @GetMapping("/assets")
    public ResponseEntity<AssetListResponse> assets(
            @CurrentPlayer PlayerPrincipal me,
            @RequestParam(name = "type", defaultValue = "VEHICLE") AssetType type) {
        List<AssetItem> items = save.listAssets(
                me.playerId(), type, storage, storageProperties.previewUrlTtl());
        // 한 사람이 가진 차는 많지 않다. 커서 페이지네이션은 목록이 커질 때 넣는다
        // (docs/mvp.md:744 "작은 정적 목록은 일반 배열").
        return ResponseEntity.ok(new AssetListResponse(items, null));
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
                .map(selection -> save.describeActiveVehicle(
                        selection, storage, storageProperties.previewUrlTtl()))
                .orElseGet(() -> ActiveVehicleDetail.none(worldId)));
    }

    /**
     * 월드별 활성 차량 지정.
     *
     * <p>월드마다 한 대만 둔다. 같은 월드에 다시 지정하면 바꿔 끼운다
     * (`uq_player_vehicle_selection`).
     */
    @PutMapping("/worlds/{worldId}/active-vehicle")
    @Transactional
    public ResponseEntity<ActiveVehicleResponse> activeVehicle(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID worldId,
            @Valid @RequestBody ActiveVehicleRequest request) {
        World world = worlds.findById(worldId).orElseThrow(ApiV1Exception::notFound);
        OwnedAsset vehicle = save.requireUsableVehicle(me.playerId(), request.vehicleAssetId());
        GamePlayer player = players.findById(me.playerId()).orElseThrow(ApiV1Exception::notFound);

        Instant now = Instant.now();
        PlayerVehicleSelection selection = selections
                .findByPlayerIdAndWorldId(me.playerId(), worldId)
                .orElseGet(() -> new PlayerVehicleSelection(player, world, vehicle));
        selection.changeVehicle(vehicle, now);
        selections.save(selection);

        return ResponseEntity.ok(new ActiveVehicleResponse(worldId, vehicle.getId(), now));
    }

}
