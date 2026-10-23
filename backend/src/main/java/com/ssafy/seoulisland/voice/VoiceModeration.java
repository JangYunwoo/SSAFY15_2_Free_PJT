package com.ssafy.seoulisland.voice;

import com.ssafy.seoulisland.identity.PlayerDisconnector;
import io.livekit.server.RoomServiceClient;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 이용 정지 때 음성 방에서 내보낸다. 이미 발급된 음성 토큰은 서버가 거둘 수 없어서
 * LiveKit 서버 API(RemoveParticipant)로 지금 방에서 내보낸다. 새 토큰은 정지 필터가 막는다.
 * 음성이 꺼져 있거나 LiveKit 이 응답하지 않으면 조용히 넘어간다 (토큰은 길어야 app.voice.token-ttl 뒤 끝난다).
 */
@Component
class VoiceModeration implements PlayerDisconnector {

    private static final Logger log = LoggerFactory.getLogger(VoiceModeration.class);

    private final VoiceProperties props;

    VoiceModeration(VoiceProperties props) {
        this.props = props;
    }

    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        if (!props.enabled() || !props.configured()) {
            return 0;
        }
        try {
            String host = props.url().replaceFirst("^ws", "http");
            var client = RoomServiceClient.createClient(host, props.apiKey(), props.apiSecret());
            var res = client.removeParticipant(props.roomName(), VoiceTokenService.identityOf(playerId)).execute();
            return res.isSuccessful() ? 1 : 0;
        } catch (Exception e) {
            log.warn("event=voice_kick_failed player={} error={}", playerId, e.getClass().getSimpleName());
            return 0;
        }
    }
}
