package com.ssafy.seoulisland.generation.content;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.generation.GenerationProfile;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 7번 도감이 쓰는 물고기 3D. <b>관리자가 승인한 결과만</b> 나온다.
 *
 * <pre>
 * GET /api/v1/fish-models   {models: [{contentKey(어종 코드), modelUrl, lodUrl, thumbnailUrl, modelSha256, lodSha256, displayLengthM, approvedAt}]}
 * </pre>
 *
 * <p>승인본이 없는 어종은 목록에 없다 — 클라이언트는 지금처럼 기본 모양을 쓴다.
 */
@RestController
public class FishModelController {

    private final ContentAssetService assets;

    public FishModelController(ContentAssetService assets) {
        this.assets = assets;
    }

    @GetMapping("/api/v1/fish-models")
    public Map<String, Object> models(@CurrentPlayer PlayerPrincipal me) {
        return Map.of("models", assets.approved(GenerationProfile.FISH));
    }
}
