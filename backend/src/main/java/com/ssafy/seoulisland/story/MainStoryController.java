package com.ssafy.seoulisland.story;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;

/**
 * 옛 김싸피 메인 스토리에서 남은 API (2026-11-06 진행 · 콘텐츠 스탬프 삭제 2단계).
 * 스냅샷 읽기 · 장기 목표 · 피날레 보기 · 운전면허 시험만 남았다. 스토리 단계를 넘기는 이벤트 API 는 없다.
 * 검토 모드(review-mode · review-step)는 admin/StoryReviewController.
 */
@RestController
@RequestMapping("/api/v1/me/main-story")
public class MainStoryController {
    private final MainStoryService service;
    private final DrivingLicenseService licenses;
    private final LongGoalService longGoals;
    private final FinaleService finale;

    public MainStoryController(MainStoryService service, DrivingLicenseService licenses, LongGoalService longGoals,
            FinaleService finale) {
        this.service = service; this.licenses = licenses; this.longGoals = longGoals; this.finale = finale;
    }

    @GetMapping
    Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }

    /** 장기 목표 현황: 프리미엄 아파트 · 레이싱 영구 숙련 · 순자산 (2번작업 5단계). */
    @GetMapping("/long-goals")
    LongGoalService.LongGoals longGoals(@CurrentPlayer PlayerPrincipal me) { return longGoals.of(me.playerId()); }

    /** 5막 최종 자격(조건별 막힌 이유) · 본편 완료 여부 · 엔딩 기록 (2번작업 8단계). */
    @GetMapping("/finale")
    FinaleService.View finale(@CurrentPlayer PlayerPrincipal me) { return finale.view(me.playerId()); }

    /** 피날레 애니메이션용 지금 기록 (6장 완료 · 다시 보기 · 1101 #22). 읽기만 한다. */
    @GetMapping("/finale/recap")
    java.util.Map<String, Object> finaleRecap(@CurrentPlayer PlayerPrincipal me) { return finale.recap(me.playerId()); }

    /** 엔딩 확인 상태 {status: WATCHED|SKIPPED|FALLBACK} — 완료 · 보상과 무관, 다시 보기마다 호출 */
    @PostMapping("/finale/ending")
    FinaleService.Ending endingViewed(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) EndingRequest body) {
        return finale.recordView(me.playerId(), body == null ? null : body.status());
    }

    record EndingRequest(String status) {}

    /** 운전면허 장내기능시험 시작 (시험장 마당 안) → { attemptId, startedAt } */
    @PostMapping("/license/test")
    DrivingLicenseService.LicenseTest startLicenseTest(@CurrentPlayer PlayerPrincipal me) {
        return licenses.startLicenseTest(me.playerId());
    }

    /** 장내기능시험 합격 신고 { attemptId } → 면허 발급 · 스냅샷 */
    @PostMapping("/license")
    Snapshot license(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) LicenseRequest body) {
        licenses.passLicenseTest(me.playerId(), body == null ? null : body.attemptId()); return service.get(me.playerId());
    }

    record LicenseRequest(java.util.UUID attemptId) {}
}
