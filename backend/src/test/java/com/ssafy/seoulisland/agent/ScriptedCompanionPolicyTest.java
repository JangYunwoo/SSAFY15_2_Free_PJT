package com.ssafy.seoulisland.agent;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class ScriptedCompanionPolicyTest {
    @Test void onlyThePresentationAccountMayStartNahyunsSilentFollow() {
        assertTrue(ScriptedCompanionPolicy.isPresenter("MC 종빈"));
        assertTrue(ScriptedCompanionPolicy.isPresenter("MC종빈"));
        assertFalse(ScriptedCompanionPolicy.isPresenter("다영캉"), "예전 닉네임은 더는 발표자가 아님");
        assertFalse(ScriptedCompanionPolicy.isPresenter("MC 종빈 "));
        assertFalse(ScriptedCompanionPolicy.isPresenter("다영"));
        assertFalse(ScriptedCompanionPolicy.isPresenter(null));
    }

    @Test void usesTheConfiguredNahyunAgentLogin() {
        assertEquals("agent877585f65383", ScriptedCompanionPolicy.NAHYUN_LOGIN_ID);
    }
}
