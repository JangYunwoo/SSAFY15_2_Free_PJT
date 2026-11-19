package com.ssafy.seoulisland.agent;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class ScriptedCompanionPolicyTest {
    @Test void onlyThePresentationAccountMayStartNahyunsSilentFollow() {
        assertTrue(ScriptedCompanionPolicy.isPresenter("다영캉"));
        assertFalse(ScriptedCompanionPolicy.isPresenter("다영캉 "));
        assertFalse(ScriptedCompanionPolicy.isPresenter("다영"));
        assertFalse(ScriptedCompanionPolicy.isPresenter(null));
    }

    @Test void usesTheConfiguredNahyunAgentLogin() {
        assertEquals("agent877585f65383", ScriptedCompanionPolicy.NAHYUN_LOGIN_ID);
    }
}
