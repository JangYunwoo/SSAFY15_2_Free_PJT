package com.ssafy.seoulisland.story;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

/**
 * 막 신규 진입 판정을 한 곳에 모은다. 막 코드는 {@link MainStoryCampaign#ACTS} 와 같다.
 *
 * <ul>
 *   <li>ACT5 = app.story.acts.act5 와 예전 app.story.finale.act5-enabled 둘 다 켜져 있을 때</li>
 *   <li>FINALE 진입 = app.story.acts.finale, 본편 완료 확정은 거기에 app.story.finale.enabled 까지</li>
 * </ul>
 */
@Component
public class StoryActGates {
    private final StoryActFlags acts;
    private final FinaleProperties finale;

    public StoryActGates(StoryActFlags acts, FinaleProperties finale) {
        this.acts = acts == null ? StoryActFlags.ALL_ON : acts;
        this.finale = finale;
    }

    /** 이 막으로 새로 들어가도 되는가. 모르는 코드는 막지 않는다. */
    public boolean allowsEntry(String act) {
        return switch (act) {
            case "PROLOGUE" -> acts.prologue();
            case "ACT1" -> acts.act1();
            case "ACT2" -> acts.act2();
            case "ACT3" -> acts.act3();
            case "ACT4" -> false; // 폐지한 사업 단계로 신규 진입하지 않는다.
            case "ACT5" -> acts.act5() && finale.act5Enabled();
            case "FINALE" -> acts.finale();
            default -> true;
        };
    }

    public boolean finaleCompletionEnabled() {
        return acts.finale() && finale.enabled();
    }

    /** 관리자 화면용: 막별 진입 · 완료 스위치 상태. */
    public Map<String, Object> describe() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (MainStoryCampaign.Act act : MainStoryCampaign.ACTS) m.put(act.code(), allowsEntry(act.code()));
        m.put("FINALE_COMPLETION", finaleCompletionEnabled());
        return m;
    }
}
