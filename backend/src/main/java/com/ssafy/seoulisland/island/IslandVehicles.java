package com.ssafy.seoulisland.island;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.asset.AssetFileRepository;
import com.ssafy.seoulisland.asset.AssetFileRole;
import com.ssafy.seoulisland.asset.AssetType;
import com.ssafy.seoulisland.asset.OwnedAsset;
import com.ssafy.seoulisland.customization.ChassisFit;
import com.ssafy.seoulisland.customization.CustomizationStore;
import com.ssafy.seoulisland.generation.GeneratedAssetRepository;
import com.ssafy.seoulisland.generation.GenerationArtifact;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.vehicle.PlayerVehicleSelectionRepository;
import com.ssafy.seoulisland.vehicle.VehicleAppearance;
import com.ssafy.seoulisland.vehicle.VehicleAppearance.Appearance;
import com.ssafy.seoulisland.vehicle.VehicleInstance;
import com.ssafy.seoulisland.vehicle.VehicleInstanceRepository;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService;
import com.ssafy.seoulisland.world.WorldRepository;

import tools.jackson.databind.json.JsonMapper;

/**
 * 섬에서 다른 주민에게 보여 줄 "내 AI 차" 확인.
 *
 * <p>클라이언트는 차 id 만 보낸다. 그 차가 정말 보낸 사람 것이고, 동글서울에서 지금 고른 차이고,
 * 탈 수 있는 상태인지는 전부 DB 로 다시 본다. 남의 차 id 를 보내면 빈 값(거절)이다.
 *
 * <p>모델 파일은 검사를 통과했고(artifact PASSED) 스캔이 깨끗하고 아직 지워지지 않은 것만 내보낸다.
 * 그렇지 않으면 차는 인정하되 {@code glbKey} 를 비워서, 보는 쪽이 기본 차 모양으로 그린다.
 *
 * <p>차종 외형(tpl.bodyClass · tpl.grade)은 이 차에 적힌 성능 모델을 지금 주인이 가졌을 때만 그 모델 값,
 * 아니면 OPEN · COMMON 이다 (활성 차량 응답과 같은 {@link VehicleModelService#effectiveModel} 규칙).
 */
@Service
public class IslandVehicles {

    static final String WORLD_CODE = "seoul-island";

    /**
     * 확인된 차 한 대.
     *
     * @param glbKey     모델 저장 키. 미검증·삭제된 모델이면 null (기본 차로 그림)
     * @param template   기능 템플릿 코드·버전·붙임새 · 차종 bodyClass · 등급 grade (보는 쪽 차체·바퀴 자리)
     * @param appearanceRevision 외형 리비전 (보는 쪽은 더 큰 리비전만 적용)
     * @param primary    차체 색 {@code #RRGGBB}, 원본 색이면 null
     * @param wheels     바퀴 방식 auto · generated · default (겉모습만)
     */
    public record Card(UUID assetId, String glbKey, Map<String, Object> template,
            long appearanceRevision, String primary, String wheels, Map<String, Artifact> artifacts, com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat, com.ssafy.seoulisland.vehicle.VehicleVisual.Config visual,
            Map<String, String> parts) {
        public Card {
            parts = parts == null ? Map.of() : parts;
        }
        public Card(UUID assetId,String glbKey,Map<String,Object> template,long revision,String primary,String wheels,Map<String,Artifact> artifacts,com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat,com.ssafy.seoulisland.vehicle.VehicleVisual.Config visual) {
            this(assetId,glbKey,template,revision,primary,wheels,artifacts,seat,visual,Map.of());
        }
        public Card(UUID assetId,String glbKey,Map<String,Object> template,long revision,String primary,String wheels,Map<String,Artifact> artifacts,com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat) {
            this(assetId,glbKey,template,revision,primary,wheels,artifacts,seat,null);
        }
        public Card(UUID assetId, String glbKey, Map<String, Object> template, long revision, String primary,
                String wheels, Map<String, Artifact> artifacts) {
            this(assetId, glbKey, template, revision, primary, wheels, artifacts, null);
        }

        /** 같은 차의 새 외형 (모델·템플릿은 그대로 → 보는 쪽이 GLB 를 다시 받지 않는다) */
        Card withSeatAppearance(long revision, String primary, String wheels, com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat) {
            return withFullAppearance(revision,primary,wheels,seat,visual);
        }
        Card withFullAppearance(long revision,String primary,String wheels,com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat,com.ssafy.seoulisland.vehicle.VehicleVisual.Config visual) {
            return withFullAppearance(revision,primary,wheels,seat,visual,parts);
        }
        /** 부위 색까지 (1116 미리 만든 차) */
        Card withFullAppearance(long revision,String primary,String wheels,com.ssafy.seoulisland.vehicle.VehicleSeat.Config seat,com.ssafy.seoulisland.vehicle.VehicleVisual.Config visual,Map<String,String> parts) {
            return new Card(assetId,glbKey,template,revision,primary,wheels,artifacts,seat,visual,parts);
        }

        Card withAppearance(long revision, String primary, String wheels) {
            return withSeatAppearance(revision, primary, wheels, seat);
        }
    }

    /**
     * 장착 꾸미기의 합성 cache PNG 한 면 (서버가 크기 · 형식 · raw RGBA 해시를 확인하고 다시 저장한 파일).
     * 원본 업로드가 아니다. 저장 키는 섬이 보낼 때 짧은 서명 주소로 바꾼다 (키 자체는 보내지 않음).
     */
    public record Artifact(String storageKey, String rawRgbaSha256) {
    }

    private final WorldRepository worlds;
    private final PlayerVehicleSelectionRepository selections;
    private final GeneratedAssetRepository generatedAssets;
    private final AssetFileRepository assetFiles;
    private final VehicleInstanceRepository vehicleInstances;
    private final JsonMapper mapper;
    private final VehicleModelService models;
    private final CustomizationStore customizations;
    private final JdbcClient db;
    private final ChassisFit chassisFit;

    public IslandVehicles(WorldRepository worlds, PlayerVehicleSelectionRepository selections,
            GeneratedAssetRepository generatedAssets, AssetFileRepository assetFiles,
            VehicleInstanceRepository vehicleInstances, JsonMapper mapper, VehicleModelService models,
            CustomizationStore customizations, JdbcClient db, ChassisFit chassisFit) {
        this.customizations = customizations;
        this.chassisFit = chassisFit;
        this.db = db;
        this.worlds = worlds;
        this.selections = selections;
        this.generatedAssets = generatedAssets;
        this.assetFiles = assetFiles;
        this.vehicleInstances = vehicleInstances;
        this.mapper = mapper;
        this.models = models;
    }

    /** playerId 가 동글서울에서 지금 고른 차가 assetId 이고 탈 수 있으면 그 차, 아니면 빈 값 */
    @Transactional(readOnly = true)
    public Optional<Card> verify(UUID playerId, UUID assetId) {
        return worlds.findByCode(WORLD_CODE)
                .flatMap(world -> selections.findByPlayerIdAndWorldId(playerId, world.getId()))
                .map(selection -> selection.getVehicleAsset())
                .filter(asset -> asset.getId().equals(assetId))
                .filter(asset -> asset.isOwnedBy(playerId)
                        && asset.getAssetType() == AssetType.VEHICLE && asset.isActive())
                .map(asset -> card(asset));
    }

    private Card card(OwnedAsset asset) {
        VehicleInstance instance = vehicleInstances.findByOwnedAssetId(asset.getId()).orElse(null);
        Appearance appearance = instance == null ? Appearance.ORIGINAL
                : VehicleAppearance.read(instance.getAppearanceConfigJson(), mapper);
        Map<String, Object> template = template(instance);
        var model = models.effectiveModel(asset.getId(), asset.getOwnerPlayer().getId());
        template.put("bodyClass", model.map(VehicleModelService.Model::bodyClass).orElse("OPEN"));
        template.put("grade", model.map(VehicleModelService.Model::gradeCode).orElse("COMMON"));
        // 실제 차 모델 차체(슈퍼카): 보는 쪽도 같은 GLB 차체로 그리도록 열쇠만 (없으면 차종 기본 차체)
        model.map(m -> m.appearance() == null ? null : m.appearance().get("realModel"))
                .ifPresent(real -> template.put("realModel", real));
        Map<String, Object> look = look(instance, asset.getOwnerPlayer().getId());
        Map<String, Artifact> artifacts = Map.of();
        if (look != null) {
            template.put("look", look);
            String bodyClass = (String) template.get("bodyClass");
            String real = template.get("realModel") instanceof String s ? s : null;
            artifacts = artifacts(instance.getActiveCustomizationId(), bodyClass, chassisFit.modelKey(bodyClass, real));
            if (!artifacts.isEmpty()) { // 스티커 그림이 생기면 보는 쪽이 다시 그리도록 열쇠에 해시를 붙임
                look.put("k", look.get("k") + "#" + artifacts.get("left").rawRgbaSha256().substring(0, 12)
                        + artifacts.get("right").rawRgbaSha256().substring(0, 12));
            }
        }
        return new Card(asset.getId(), verifiedModelKey(asset), template,
                instance == null ? 0 : instance.getAppearanceRevision(), appearance.primary(), appearance.wheels(), artifacts, appearance.seat(),appearance.visual(), appearance.parts());
    }

    /**
     * 장착 preset 의 지금 version · 지금 차종 · 실제 차 모델로 합성된 cache 만 (스티커가 그려진 옆면).
     * 다른 차종 · 다른 모델 · 옛 version 의 cache 는 엉뚱한 자리에 그려지므로 보내지 않는다 (보는 쪽은 색만).
     * real_model 이 없는 cache 는 차종 박스 영역으로 합성한 것(예전 · 모델을 못 받은 화면): 같은 차종이면 그대로 보낸다
     */
    private Map<String, Artifact> artifacts(UUID customizationId, String bodyClass, String realModel) {
        Map<String, Artifact> out = new LinkedHashMap<>();
        db.sql("""
                SELECT a.side, a.raw_rgba_sha256, u.storage_key
                  FROM vehicle_customization_artifacts a
                  JOIN vehicle_customizations c ON c.id = a.customization_id
                  JOIN uploaded_files u ON u.id = a.file_id
                 WHERE a.customization_id = ? AND a.customization_version = c.version AND a.body_class = ?
                   AND (a.real_model IS NULL OR a.real_model = ?)
                   AND u.purged_at IS NULL
                """).params(customizationId, bodyClass, realModel)
                .query((rs, n) -> out.put(rs.getString("side"),
                        new Artifact(rs.getString("storage_key"), rs.getString("raw_rgba_sha256"))))
                .list();
        return out.size() == 2 ? Map.copyOf(out) : Map.of(); // 두 면이 다 있을 때만
    }

    /**
     * 절차형 차의 장착 꾸미기 색 { b: 차체색, s: 보조색, f: 마감, k: "preset id@version" }. GLB 차 · 꾸미기 없음이면 null.
     * 색은 저장할 때 검증된 값이지만 여기서도 {@code #RRGGBB} · 아는 마감만 보낸다 (스티커 · 업로드 파일은 보내지 않음).
     */
    private Map<String, Object> look(VehicleInstance instance, UUID ownerId) {
        if (instance == null || !instance.isProcedural() || instance.getActiveCustomizationId() == null) {
            return null;
        }
        try {
            var preset = customizations.requirePreset(ownerId, instance.getActiveCustomizationId());
            var data = preset.data();
            String body = hex(data.path("bodyColor").asString(null));
            String secondary = hex(data.path("secondaryColor").asString(null));
            String finish = data.path("finish").asString("matte");
            if (body == null || secondary == null) {
                return null;
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("b", body);
            out.put("s", secondary);
            out.put("f", FINISHES.contains(finish) ? finish : "matte");
            out.put("k", preset.id() + "@" + preset.version());
            return out;
        } catch (RuntimeException e) {
            return null; // 꾸미기를 못 읽으면 보는 쪽 기본색 (차 자체는 인정)
        }
    }

    private static final java.util.Set<String> FINISHES = java.util.Set.of("matte", "glossy", "metallic");

    private static String hex(String v) {
        return v != null && v.matches("#[0-9A-Fa-f]{6}") ? v.toUpperCase() : null;
    }

    /** 검사를 통과한 그 결과 파일이 자산의 GLB 로 붙어 있고 지금도 받을 수 있을 때만 */
    private String verifiedModelKey(OwnedAsset asset) {
        GenerationArtifact artifact = generatedAssets.findById(asset.getId())
                // 관리자가 끈 자산(8번 3단계)은 모델을 내보내지 않는다 → 보는 쪽이 기본 차로 그림
                .filter(generated -> !generated.isDisabled())
                .map(generated -> generated.getGenerationArtifact())
                .orElse(null);
        if (artifact == null || artifact.getValidationStatus() != ValidationStatus.PASSED) {
            return null;
        }
        return assetFiles.findByAssetIdAndFileRole(asset.getId(), AssetFileRole.GLB)
                .map(file -> file.getUploadedFile())
                .filter(file -> file.getId().equals(artifact.getModelFile().getId()))
                .filter(file -> file.isClean() && file.isAvailable())
                .map(UploadedFile::getStorageKey)
                .orElse(null);
    }

    private Map<String, Object> template(VehicleInstance instance) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (instance != null) {
            var tpl = instance.getVehicleTemplate();
            out.put("code", tpl.getCode());
            out.put("version", tpl.getVersion());
            String raw = tpl.getAttachmentConfigJson();
            if (raw != null && !raw.isBlank()) {
                out.put("attachment", mapper.readTree(raw));
            }
        }
        return out;
    }
}
