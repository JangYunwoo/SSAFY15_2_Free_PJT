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
