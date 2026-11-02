package com.ssafy.seoulisland.story;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 막 신규 진입 판정을 한 곳에 모은다. 막 코드는 {@link MainStoryCampaign#ACTS} 와 같다.
 *
 * <ul>
 *   <li>ACT5 = app.story.acts.act5 와 예전 app.story.finale.act5-enabled 둘 다 켜져 있을 때</li>
 *   <li>FINALE 진입 = app.story.acts.finale, 본편 완료 확정은 거기에 app.story.finale.enabled 까지</li>
 *   <li>사업 신규 등록 = app.story.acts.act4 와 app.story.business.enabled</li>
 * </ul>
 */
@Component
public class StoryActGates {
    private final StoryActFlags acts;
    private final FinaleProperties finale;
    private final boolean businessEnabled;

    public StoryActGates(StoryActFlags acts, FinaleProperties finale,
            @Value("${app.story.business.enabled:true}") boolean businessEnabled) {
        this.acts = acts == null ? StoryActFlags.ALL_ON : acts;
        this.finale = finale;
        this.businessEnabled = businessEnabled;
    }

    /** 이 막으로 새로 들어가도 되는가. 모르는 코드는 막지 않는다. */
    public boolean allowsEntry(String act) {
        return switch (act) {
            case "PROLOGUE" -> acts.prologue();
            case "ACT1" -> acts.act1();
            case "ACT2" -> acts.act2();
            case "ACT3" -> acts.act3();
            case "ACT4" -> acts.act4();
            case "ACT5" -> acts.act5() && finale.act5Enabled();
            case "FINALE" -> acts.finale();
            default -> true;
        };
    }

    public boolean finaleCompletionEnabled() {
        return acts.finale() && finale.enabled();
    }

    public boolean businessRegistrationEnabled() {
        return acts.act4() && businessEnabled;
    }

    /** 관리자 화면용: 막별 진입 · 완료 · 사업 등록 스위치 상태. */
    public Map<String, Object> describe() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (MainStoryCampaign.Act act : MainStoryCampaign.ACTS) m.put(act.code(), allowsEntry(act.code()));
        m.put("FINALE_COMPLETION", finaleCompletionEnabled());
        m.put("BUSINESS_REGISTRATION", businessRegistrationEnabled());
        return m;
    }
}
