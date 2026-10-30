package com.ssafy.seoulisland.minigame;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ConstructionResultsTest {
    @Test void masteryChangesJobsAndServerCalculatesCoinsAndXp() {
        for(int xp:new int[]{0,199,200,699,700}) {
            int jobs=xp>=700?1:xp>=200?2:3;
            var details=new ConstructionResults.Details(jobs*3+1,jobs,0,jobs);
            int coins=ConstructionResults.coins(details);
            assertThat(ConstructionResults.valid(details,coins,xp)).isTrue();
            assertThat(coins).isBetween(300,450);
            assertThat(ConstructionResults.award(UUID.randomUUID(),UUID.randomUUID(),coins,100,details).xp()).isEqualTo(100+(jobs*3+1)*5);
        }
    }
    @Test void rejectsMissingIncompleteInflatedAndWrongMasteryResults() {
        assertThat(ConstructionResults.valid(null,415,0)).isFalse();
        for(var details:new ConstructionResults.Details[]{
            new ConstructionResults.Details(10,3,0,3), // incorrect reward below
            new ConstructionResults.Details(10,3,0,2),
            new ConstructionResults.Details(10,2,0,3),
            new ConstructionResults.Details(11,2,0,3),
            new ConstructionResults.Details(10,3,-1,3),
            new ConstructionResults.Details(10,3,10001,3),
            new ConstructionResults.Details(-1,14,0,3)})
            assertThat(ConstructionResults.valid(details,450,0)).isFalse();
        assertThat(ConstructionResults.valid(new ConstructionResults.Details(10,3,0,3),415,200)).isFalse();
        assertThat(ConstructionResults.valid(new ConstructionResults.Details(0,13,0,3),300,0)).isTrue();
    }
}
