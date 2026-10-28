package com.ssafy.seoulisland.story;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.ssafy.seoulisland.identity.auth.CurrentPlayerArgumentResolver;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

class MainStoryControllerTest {

    @Test
    void coexPosterEventUsesTheAuthenticatedPlayerAndReturnsTheUpdatedStory() throws Exception {
        MainStoryService story = mock(MainStoryService.class);
        StoryProgressionService progression = mock(StoryProgressionService.class);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new MainStoryController(story, progression))
                .setCustomArgumentResolvers(new CurrentPlayerArgumentResolver())
                .build();
        PlayerPrincipal player = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "tester");
        SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(player, null, List.of()));
        try {
            mvc.perform(post("/api/v1/me/main-story/events/coex-poster-checked"))
                    .andExpect(status().isOk());
        } finally {
            SecurityContextHolder.clearContext();
        }

        verify(progression).checkedCoexPoster(player.playerId());
        verify(story).get(player.playerId());
    }
}
