package com.ssafy.seoulisland.fishing;

import com.ssafy.seoulisland.admin.AdminWrite;
import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** 관리자 낚시 · 도감 (/api/v1/admin/fishing/**, 관리자만 · CSRF · 사유 필수 · 감사 기록) */
@RestController
@RequestMapping("/api/v1/admin/fishing")
public class FishingAdminController {
    private final FishingAdminService admin;
    private final AdminGuard guard;
    private final FishingPaceGuard pace;

    public FishingAdminController(FishingAdminService admin, AdminGuard guard, FishingPaceGuard pace) {
        this.admin = admin;
        this.guard = guard;
        this.pace = pace;
    }

    public record ReasonBody(String reason) {}

    @GetMapping
    public Map<String, Object> overview(@CurrentPlayer PlayerPrincipal me) {
        guard.require(me.accountId());
        return admin.overview();
    }

    /** 낚시 매크로 방어 관측 — 기준값 · 지금 쉬는 플레이어 · 최근 경고/쉬어가기 기록 · 24시간 횟수 (읽기 전용) */
    @GetMapping("/pace")
    public Map<String, Object> pace(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "100") int limit) {
        guard.require(me.accountId());
        return pace.overview(limit);
    }

    /** 쉬어가기 해제 (오탐 구제): 바로 다시 던질 수 있고, 24시간 반복 횟수 · 경고도 지운다. 사유 필수 · 감사 로그 */
    @AdminWrite("FISH_PACE_RELEASE")
    @PostMapping("/pace/{playerId}/release")
    public Map<String, Object> releasePace(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @RequestBody ReasonBody body) {
        guard.require(me.accountId());
        return admin.releasePace(me.playerId(), playerId, body == null ? null : body.reason());
    }

    @AdminWrite("FISH_SPECIES_UPDATE")
    @PutMapping("/species/{code}")
    public Map<String, Object> species(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody FishingAdminService.SpeciesUpdate body) {
        guard.require(me.accountId());
        return admin.updateSpecies(me.playerId(), code, body);
    }

    @AdminWrite("FISH_GRADE_MIX_UPDATE")
    @PutMapping("/grade-mix")
    public Map<String, Object> mix(@CurrentPlayer PlayerPrincipal me, @RequestBody FishingAdminService.MixUpdate body) {
        guard.require(me.accountId());
        return admin.updateMix(me.playerId(), body);
    }

    @AdminWrite("FISH_FLAG_SET")
    @PutMapping("/flags/{code}")
    public Map<String, Boolean> flag(@CurrentPlayer PlayerPrincipal me, @PathVariable String code,
            @RequestBody FishingAdminService.FlagUpdate body) {
        guard.require(me.accountId());
        return admin.setFlag(me.playerId(), code, body);
    }

    @AdminWrite("FISH_COLLECTION_FORCE_REGISTER")
    @PostMapping("/players/{playerId}/collection/{code}")
    public Map<String, Object> forceRegister(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @PathVariable String code,
            @RequestBody ReasonBody body) {
        guard.require(me.accountId());
        return admin.forceRegister(me.playerId(), playerId, code, body == null ? null : body.reason());
    }

    /** 계정 도감 보기 — 읽기 전용 (플레이어 도감과 같은 모양 + speciesName · player) */
    @GetMapping("/players/{playerId}/collection")
    public Map<String, Object> collection(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        guard.require(me.accountId());
        return admin.viewCollection(playerId);
    }

    /** 도감 모두 켜기 — 아무 계정, 보상 없음 (운영자 QA) */
    @AdminWrite("FISH_COLLECTION_UNLOCK_ALL")
    @PostMapping("/players/{playerId}/collection/unlock-all")
    public Map<String, Object> unlockAll(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @RequestBody ReasonBody body) {
        guard.require(me.accountId());
        return admin.unlockAll(me.playerId(), playerId, body == null ? null : body.reason());
    }

    /** 유저 상세 창 「물고기 도감 전부 보기」 스위치 상태 */
    @GetMapping("/players/{playerId}/collection/unlock-all")
    public Map<String, Object> unlockAllState(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        guard.require(me.accountId());
        return admin.unlockAllState(playerId);
    }

    /** 도감 모두 끄기 — 모두 켜기로 넣은 칸만 지움 (직접 낚은 기록은 그대로) */
    @AdminWrite("FISH_COLLECTION_LOCK_ALL")
    @DeleteMapping("/players/{playerId}/collection/unlock-all")
    public Map<String, Object> lockAll(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @RequestParam String reason) {
        guard.require(me.accountId());
        return admin.lockAll(me.playerId(), playerId, reason);
    }

    @AdminWrite("FISH_COLLECTION_RESET")
    @DeleteMapping("/players/{playerId}/collection")
    public Map<String, Object> reset(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @RequestParam String reason) {
        guard.require(me.accountId());
        return admin.resetCollection(me.playerId(), playerId, reason);
    }
}
