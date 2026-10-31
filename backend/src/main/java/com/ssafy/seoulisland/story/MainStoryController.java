package com.ssafy.seoulisland.story;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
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

    public MainStoryController(MainStoryService service, StoryProgressionService progression, ContentPassportService passport,
            LongGoalService longGoals) {
        this.service = service; this.progression = progression; this.passport = passport; this.longGoals = longGoals;
    }

    @GetMapping
    Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }

    /** 막 구조와 콘텐츠 여권 (서버 원장으로 소급 채움) */
    @GetMapping("/passport")
    ContentPassportService.Passport passport(@CurrentPlayer PlayerPrincipal me) { return passport.get(me.playerId()); }

    /** 장기 목표 현황: 프리미엄 아파트 · 레이싱 영구 숙련 · 순자산 (2번작업 5단계). */
    @GetMapping("/long-goals")
    LongGoalService.LongGoals longGoals(@CurrentPlayer PlayerPrincipal me) { return longGoals.of(me.playerId()); }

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
