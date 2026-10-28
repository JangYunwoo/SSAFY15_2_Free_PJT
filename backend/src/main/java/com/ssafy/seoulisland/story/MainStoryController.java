package com.ssafy.seoulisland.story;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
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

    public MainStoryController(MainStoryService service, StoryProgressionService progression) {
        this.service = service; this.progression = progression;
    }

    @GetMapping
    Snapshot get(@CurrentPlayer PlayerPrincipal me) { return service.get(me.playerId()); }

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

    @PostMapping("/events/map-opened")
    Snapshot mapOpened(@CurrentPlayer PlayerPrincipal me) {
        progression.openedMap(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/local-npc-talked")
    Snapshot localNpcTalked(@CurrentPlayer PlayerPrincipal me) {
        progression.talkedToLocalNpc(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/tutorial-complete")
    Snapshot tutorialComplete(@CurrentPlayer PlayerPrincipal me) {
        progression.completedTutorial(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/failure")
    Snapshot failure(@CurrentPlayer PlayerPrincipal me) {
        progression.recordFailure(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/license")
    Snapshot license(@CurrentPlayer PlayerPrincipal me) {
        progression.issueLicense(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/events/combine-clues")
    Snapshot combineClues(@CurrentPlayer PlayerPrincipal me) {
        progression.combineClues(me.playerId()); return service.get(me.playerId());
    }

    @PostMapping("/completions/{chapter}/ack")
    Snapshot acknowledgeCompletion(@CurrentPlayer PlayerPrincipal me, @PathVariable int chapter) {
        return service.acknowledgeCompletion(me.playerId(), chapter);
    }

    @PostMapping("/events/walking-challenge")
    Snapshot walkingChallenge(@CurrentPlayer PlayerPrincipal me) {
        progression.advanceWalkingChallenge(me.playerId()); return service.get(me.playerId());
    }
}
