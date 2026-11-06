package com.ssafy.seoulisland.story;

import java.util.Map;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;

/**
 * 고향 친구 개인화 프로필 (main-story-v2.md 5-2 · 폰 '내 이야기').
 * 재회 · 레미 · 몽실 상담 대화 API(/api/v1/story/*)는 메인 스토리 진행과 함께 없앴다 (2026-11-06).
 * <pre>
 * GET    /api/v1/me/story-profile           저장된 칸 + reunionDone
 * PUT    /api/v1/me/story-profile           부분 수정 {nickname?, memory?, hobby?, …} (null · "" = 지우기)
 * DELETE /api/v1/me/story-profile/{field}   칸 하나 지우기 (설정 화면)
 * </pre>
 */
@RestController
public class StoryProfileController {
    private final StoryProfileService profiles;

    public StoryProfileController(StoryProfileService profiles) {
        this.profiles = profiles;
    }

    @GetMapping("/api/v1/me/story-profile")
    Map<String, Object> get(@CurrentPlayer PlayerPrincipal me) { return profiles.get(me.playerId()); }

    @PutMapping("/api/v1/me/story-profile")
    Map<String, Object> update(@CurrentPlayer PlayerPrincipal me, @RequestBody JsonNode body) {
        return profiles.update(me.playerId(), body);
    }

    @DeleteMapping("/api/v1/me/story-profile/{field}")
    Map<String, Object> delete(@CurrentPlayer PlayerPrincipal me, @PathVariable String field) {
        return profiles.delete(me.playerId(), field);
    }
}
