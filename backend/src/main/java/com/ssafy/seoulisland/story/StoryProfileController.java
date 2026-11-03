package com.ssafy.seoulisland.story;

import java.util.Map;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;
import com.ssafy.seoulisland.story.StoryProfileService.ReunionRequest;
import com.ssafy.seoulisland.story.StoryProfileService.RemiRequest;
import com.ssafy.seoulisland.story.StoryProfileService.RealtorRequest;

import tools.jackson.databind.JsonNode;

/**
 * 고향 친구 개인화 프로필 (main-story-v2.md 5-2) · 재회 대화 (REUNION_TALK, 14-5).
 * <pre>
 * GET    /api/v1/me/story-profile           저장된 칸 + reunionDone
 * PUT    /api/v1/me/story-profile           부분 수정 {nickname?, memory?, hobby?, …} (null · "" = 지우기)
 * DELETE /api/v1/me/story-profile/{field}   칸 하나 지우기 (설정 화면)
 * POST   /api/v1/story/reunion              {nickname?, memoryChoice?, memoryText?, skip?} → {profile, mainStory}
 * POST   /api/v1/story/realtor-consultation {reasonChoice? | reasonText?} → {profile, mainStory}
 * </pre>
 */
@RestController
public class StoryProfileController {
    private final StoryProfileService profiles;
    private final MainStoryService story;

    public StoryProfileController(StoryProfileService profiles, MainStoryService story) {
        this.profiles = profiles; this.story = story;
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

    public record ReunionResponse(Map<String, Object> profile, Snapshot mainStory) {}

    @PostMapping("/api/v1/story/reunion")
    ReunionResponse reunion(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) ReunionRequest body) {
        Map<String, Object> profile = profiles.reunion(me.playerId(), body);
        return new ReunionResponse(profile, story.get(me.playerId()));
    }

    @PostMapping("/api/v1/story/remi-conversation")
    ReunionResponse remiConversation(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) RemiRequest body) {
        Map<String, Object> profile = profiles.remiConversation(me.playerId(), body);
        return new ReunionResponse(profile, story.get(me.playerId()));
    }

    @PostMapping("/api/v1/story/realtor-consultation")
    ReunionResponse consultRealtor(@CurrentPlayer PlayerPrincipal me, @RequestBody RealtorRequest body) {
        Map<String, Object> profile = profiles.consultRealtor(me.playerId(), body);
        return new ReunionResponse(profile, story.get(me.playerId()));
    }
}
