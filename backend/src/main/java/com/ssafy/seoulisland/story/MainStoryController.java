package com.ssafy.seoulisland.story;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.MainStoryDtos.Snapshot;

@RestController
@RequestMapping("/api/v1/me/main-story")
public class MainStoryController {
    private final MainStoryService service;
    private final StoryProgressionService progression;
    private final ContentPassportService passport;
    private final LongGoalService longGoals;
    private final FinaleService finale;

    public MainStoryController(MainStoryService service, StoryProgressionService progression, ContentPassportService passport,
            LongGoalService longGoals, FinaleService finale) {
        this.service = service; this.progression = progression; this.passport = passport; this.longGoals = longGoals;
        this.finale = finale;
    }

    @GetMapping
    Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }

    /** 막 구조와 콘텐츠 스탬프 (서버 원장으로 소급 채움) */
    @GetMapping("/passport")
    ContentPassportService.Passport passport(@CurrentPlayer PlayerPrincipal me) { return passport.get(me.playerId()); }

    /** 장기 목표 현황: 프리미엄 아파트 · 레이싱 영구 숙련 · 순자산 (2번작업 5단계). */
    @GetMapping("/long-goals")
    LongGoalService.LongGoals longGoals(@CurrentPlayer PlayerPrincipal me) { return longGoals.of(me.playerId()); }

    /** 5막 최종 자격(조건별 막힌 이유) · 본편 완료 여부 · 엔딩 기록 (2번작업 8단계). */
    @GetMapping("/finale")
    FinaleService.View finale(@CurrentPlayer PlayerPrincipal me) { return finale.view(me.playerId()); }

    /** 피날레 애니메이션용 지금 기록 (6장 완료 · 다시 보기 · 1101 #22). 읽기만 한다. */
    @GetMapping("/finale/recap")
    java.util.Map<String, Object> finaleRecap(@CurrentPlayer PlayerPrincipal me) { return finale.recap(me.playerId()); }

    /** 본편 완료 확정 (Idempotency-Key 필수). 서버가 자격을 다시 판정하고 보상 · 기록 스냅샷을 한 번만 만든다. */
    @PostMapping("/finale/complete")
    ResponseEntity<?> completeFinale(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        var result = finale.complete(me.playerId(), key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    /** 엔딩 확인 상태 {status: WATCHED|SKIPPED|FALLBACK} — 완료 · 보상과 무관, 다시 보기마다 호출 */
    @PostMapping("/finale/ending")
    FinaleService.Ending endingViewed(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) EndingRequest body) {
        return finale.recordView(me.playerId(), body == null ? null : body.status());
    }

    record EndingRequest(String status) {}

    @PostMapping("/opt-in")
    Snapshot optIn(@CurrentPlayer PlayerPrincipal me) { return service.optIn(me.playerId()); }

    @PostMapping("/pause")
    Snapshot pause(@CurrentPlayer PlayerPrincipal me) { return service.pause(me.playerId()); }

    @PostMapping("/resume")
    Snapshot resume(@CurrentPlayer PlayerPrincipal me) { return service.resume(me.playerId()); }

    @PostMapping("/events/kimssafy-met")
    Snapshot kimssafyMet(@CurrentPlayer PlayerPrincipal me) {
        progression.talkedToKimssafy(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/gwanghwamun-tour-complete")
    Snapshot gwanghwamunTourComplete(@CurrentPlayer PlayerPrincipal me) {
        progression.completedGwanghwamunTour(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/gyeongbok-lap")
    Snapshot gyeongbokLap(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) GyeongbokLapRequest body) {
        progression.advanceGyeongbokLap(me.playerId(), body == null ? null : body.checkpoint()); return service.get(me.playerId());
    }

    record GyeongbokLapRequest(String checkpoint) {}

    @PostMapping("/events/map-opened")
    Snapshot mapOpened(@CurrentPlayer PlayerPrincipal me) {
        progression.openedMap(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/local-npc-talked")
    Snapshot localNpcTalked(@CurrentPlayer PlayerPrincipal me) {
        progression.talkedToLocalNpc(me.playerId()); return service.get(me.playerId());
    }

    /** 1장 걸어서 홍대 도착 (서버 위치로 확인 · 1101 #5) */
    @PostMapping("/events/hongdae-arrived")
    Snapshot hongdaeArrived(@CurrentPlayer PlayerPrincipal me) {
        progression.arrivedHongdae(me.playerId()); return service.get(me.playerId());
    }

    /** 1장 홍대 둘러보기 한 자리 (서버 위치로 확인) */
    @PostMapping("/events/hongdae-spot")
    Snapshot hongdaeSpot(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) GyeongbokLapRequest body) {
        progression.visitHongdaeSpot(me.playerId(), body == null ? null : body.checkpoint()); return service.get(me.playerId());
    }

    /** 2장 보리와 이야기 (지하철이 아니어도 보리에게 가는 단계 통과 · 1101 #6) */
    @PostMapping("/events/bori-met")
    Snapshot boriMet(@CurrentPlayer PlayerPrincipal me) {
        progression.metBori(me.playerId()); return service.get(me.playerId());
    }

    /** 2장 강남 유나와 이야기 (1101 #7) */
    @PostMapping("/events/yuna-met")
    Snapshot yunaMet(@CurrentPlayer PlayerPrincipal me) {
        progression.metYuna(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/subway-ride")
    Snapshot subwayRide(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) SubwayRideRequest body) {
        progression.completedSubwayRide(me.playerId(), body == null ? null : body.from(), body == null ? null : body.to());
        return service.get(me.playerId());
    }

    record SubwayRideRequest(String from, String to) {}

    @PostMapping("/events/tutorial-complete")
    Snapshot tutorialComplete(@CurrentPlayer PlayerPrincipal me) {
        progression.completedTutorial(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/failure")
    Snapshot failure(@CurrentPlayer PlayerPrincipal me) {
        progression.recordFailure(me.playerId()); return service.get(me.playerId());
    }

    /** 운전면허 장내기능시험 시작 (시험장 마당 안) → { attemptId, startedAt } */
    @PostMapping("/license/test")
    StoryProgressionService.LicenseTest startLicenseTest(@CurrentPlayer PlayerPrincipal me) {
        return progression.startLicenseTest(me.playerId());
    }

    /** 장내기능시험 합격 신고 { attemptId } → 면허 발급 (면허 단계면 완료) */
    @PostMapping("/license")
    Snapshot license(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) LicenseRequest body) {
        progression.passLicenseTest(me.playerId(), body == null ? null : body.attemptId()); return service.get(me.playerId());
    }

    record LicenseRequest(java.util.UUID attemptId) {}

    @PostMapping("/events/combine-clues")
    Snapshot combineClues(@CurrentPlayer PlayerPrincipal me) {
        progression.combineClues(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/rubber-duck-viewed")
    Snapshot rubberDuckViewed(@CurrentPlayer PlayerPrincipal me) {
        progression.viewedRubberDuck(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/completions/{chapter}/ack")
    Snapshot acknowledgeCompletion(@CurrentPlayer PlayerPrincipal me, @PathVariable int chapter) {
        return service.acknowledgeCompletion(me.playerId(), chapter);
    }

    @PostMapping("/events/walking-challenge")
    Snapshot walkingChallenge(@CurrentPlayer PlayerPrincipal me) {
        progression.advanceWalkingChallenge(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/first-vehicle-received")
    Snapshot firstVehicleReceived(@CurrentPlayer PlayerPrincipal me) {
        progression.receiveFirstVehicle(me.playerId()); return service.get(me.playerId());
    }
}
