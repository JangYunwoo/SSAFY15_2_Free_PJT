package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.*;
import java.util.UUID;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.json.JsonMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.PostgresInitializer;

@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class NpcVoiceSettingsPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired NpcAdminController controller;
    @Autowired NpcVoiceSettings voiceSettings;
    @Autowired JsonMapper json;
    @org.springframework.test.context.bean.override.mockito.MockitoBean NpcVoice voice;

    @Test void savesExactCandidateBytesAndUsesThemAfterReload() {
        String code = "jinuk";
        jdbc.update("DELETE FROM npc_voice_settings WHERE npc_code = ?", code);
        var me = admin(true);
        var wav = NpcVoiceCandidatesTest.wav();
        org.mockito.Mockito.when(voice.speak(org.mockito.ArgumentMatchers.eq(code),
                org.mockito.ArgumentMatchers.eq(NpcVoiceCandidates.TEXT), org.mockito.ArgumentMatchers.eq(1.0),
                org.mockito.ArgumentMatchers.anyDouble(), org.mockito.ArgumentMatchers.any())).thenReturn(wav);
        var candidate = controller.voiceCandidate(me, code, new NpcAdminController.VoiceCandidateRequest(json.valueToTree(0))).getBody();
        assertThat(java.util.Base64.getDecoder().decode(candidate.audio())).isEqualTo(wav);
        var request = new NpcAdminController.VoiceSaveRequest(null, json.valueToTree(0), "candidate chosen", candidate.id());
        assertThat(controller.saveVoice(me, code, request).referenceSaved()).isTrue();
        var reloaded = new NpcVoiceSettings(jdbc).customized(code);
        assertThat(reloaded.reference().wav()).isEqualTo(wav);
        assertThat(reloaded.reference().text()).isEqualTo(candidate.text());
        assertThatThrownBy(() -> controller.saveVoice(me, code, request)).extracting("code").isEqualTo("VOICE_SETTINGS_CONFLICT");
        assertThat(controller.saveVoice(me, code, request(reloaded.settings(), 1, "use design")).referenceSaved()).isFalse();
        assertThat(voiceSettings.customized(code).reference()).isNull();
    }
    @Test void saveReloadAndRejectStaleRevision() {
        jdbc.update("DELETE FROM npc_voice_settings WHERE npc_code = ?", "seohyun");
        var first = new NpcVoiceSettings(jdbc);
        var initial = first.get("seohyun");
        assertThat(initial.revision()).isZero();
        assertThat(initial.customized()).isFalse();
        var settings = new NpcVoiceSettings.Settings("female", "teenager", "high", "whisper", 1.3, 100L);
        assertThat(first.save("seohyun", settings, 0L).revision()).isEqualTo(1);
        var reloaded = new NpcVoiceSettings(jdbc).get("seohyun");
        assertThat(reloaded.settings()).isEqualTo(settings);
        assertThat(reloaded.customized()).isTrue();
        assertThatThrownBy(() -> first.save("seohyun", settings, 0L)).extracting("code").isEqualTo("VOICE_SETTINGS_CONFLICT");
        assertThat(first.save("seohyun", settings, 1L).revision()).isEqualTo(2);
        assertThatThrownBy(() -> first.save("seohyun", settings, 1L)).extracting("code").isEqualTo("VOICE_SETTINGS_CONFLICT");
    }
    @Test void controllerSavesSettingsAndAuditsBeforeAndAfter() {
        String code = "seoa";
        jdbc.update("DELETE FROM npc_voice_settings WHERE npc_code = ?", code);
        var me = admin(true);
        var before = voiceSettings.get(code);
        var settings = new NpcVoiceSettings.Settings("female", "teenager", "high", "whisper", 1.3, 100L);

        var saved = controller.saveVoice(me, code, request(settings, 0, "voice tuning"));

        assertThat(saved.revision()).isEqualTo(1);
        assertThat(saved.settings()).isEqualTo(settings);
        assertThat(voiceSettings.get(code)).isEqualTo(saved);
        var audit = jdbc.queryForMap("SELECT reason, target_type, target_id, payload::text AS payload FROM admin_actions WHERE admin_player_id = ? AND action = ?", me.playerId(), "NPC_VOICE_SETTINGS");
        assertThat(audit.get("reason")).isEqualTo("voice tuning");
        assertThat(audit.get("target_type")).isEqualTo("npc");
        assertThat(audit.get("target_id")).isEqualTo(code);
        var payload = json.readTree((String) audit.get("payload"));
        assertThat(json.treeToValue(payload.path("before"), NpcVoiceSettings.Entry.class)).isEqualTo(before);
        assertThat(json.treeToValue(payload.path("after"), NpcVoiceSettings.Entry.class)).isEqualTo(saved);
    }

    @Test void controllerRollsBackSettingsWhenAuditWriteFails() {
        String code = "yujin";
        jdbc.update("DELETE FROM npc_voice_settings WHERE npc_code = ?", code);
        var initial = new NpcVoiceSettings.Settings("female", "young_adult", "low", "normal", 0.8, 123L);
        var before = voiceSettings.save(code, initial, 0L);
        var me = admin(false);
        var changed = new NpcVoiceSettings.Settings("female", "teenager", "high", "whisper", 1.3, 100L);

        assertThatThrownBy(() -> controller.saveVoice(me, code, request(changed, 1, "voice tuning")))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        assertThat(voiceSettings.get(code)).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id = ?", Long.class, me.playerId())).isZero();
    }

    private PlayerPrincipal admin(boolean withPlayer) {
        var account = UUID.randomUUID();
        var player = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id, role, status) VALUES (?, 'ADMIN', 'ACTIVE')", account);
        if (withPlayer) {
            jdbc.update("INSERT INTO players(id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)", player, account, "v" + player.toString().substring(0, 8));
        }
        return new PlayerPrincipal(account, player, "admin");
    }

    private NpcAdminController.VoiceSaveRequest request(NpcVoiceSettings.Settings settings, long revision, String reason) {
        return new NpcAdminController.VoiceSaveRequest(json.valueToTree(settings), json.valueToTree(revision), reason, null);
    }
}
