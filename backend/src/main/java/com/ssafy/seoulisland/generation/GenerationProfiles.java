package com.ssafy.seoulisland.generation;

import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 작업이 따를 검사 기준을 고른다.
 *
 * <ol>
 *   <li>작업의 프로필에 자기 {@code limit_config_json} 이 있으면 그것 (물고기 · 가구 · 치장).</li>
 *   <li>없으면 작업에 고정된 차량 템플릿의 {@code limit_config_json} (차량 — 지금과 같다).</li>
 * </ol>
 *
 * <p>차량 작업은 프로필에 기준이 없으므로 예전과 똑같이 템플릿 버전 기준으로 검사된다.
 */
@Component
public class GenerationProfiles {

    private final GenerationProfileRepository profiles;

    public GenerationProfiles(GenerationProfileRepository profiles) {
        this.profiles = profiles;
    }

    @Transactional(readOnly = true)
    public String limitConfigFor(GenerationJob job) {
        String code = job.getProfileCode();
        if (code != null) {
            GenerationProfile profile = profiles.findById(code).orElse(null);
            if (profile != null && profile.hasOwnLimits()) {
                return profile.getLimitConfigJson();
            }
        }
        VehicleTemplate template = job.getVehicleTemplate();
        if (template == null) {
            throw new IllegalStateException("검사 기준이 없는 작업입니다: profile=" + code);
        }
        return template.getLimitConfigJson();
    }
}
