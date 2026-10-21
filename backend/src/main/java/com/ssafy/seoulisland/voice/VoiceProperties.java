package com.ssafy.seoulisland.voice;

import java.time.Duration;
import java.util.regex.Pattern;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 근접 보이스 설정 (app.voice.*). 음성 미디어는 LiveKit SFU 가 맡고, 서버는 참가 토큰만 발급한다.
 *
 * <p>{@code enabled=false}(기본)면 secret 없이도 앱이 정상 기동하고 토큰 API 는 {@code 503 VOICE_DISABLED} 를 준다.
 * 켜져 있는데 주소·키가 비었으면 {@link com.ssafy.seoulisland.ops.RequiredConfigValidator} 가 prod 에서 기동을 멈추고,
 * 로컬에서는 경고만 남긴 채 토큰 API 가 {@code 503 VOICE_NOT_CONFIGURED} 를 준다.
 *
 * @param enabled     보이스 기능 스위치 ({@code VOICE_ENABLED})
 * @param url         브라우저가 붙을 LiveKit 주소 ws:// 또는 wss:// ({@code LIVEKIT_URL}). 프런트에는 이 값만 나간다
 * @param apiKey      LiveKit API key ({@code LIVEKIT_API_KEY}). 백엔드에서만 쓴다
 * @param apiSecret   LiveKit API secret ({@code LIVEKIT_API_SECRET}). 백엔드에서만 쓰고 로그에 남기지 않는다
 * @param roomName    모두가 들어가는 방 이름. 요청 값이 아니라 이 설정만 쓴다
 * @param tokenTtl    참가 토큰 유효 시간 (1분 ~ 1시간). 접속한 뒤 갱신은 LiveKit 서버가 한다
 * @param tokenLimit  한 회원이 {@code tokenWindow} 안에 받을 수 있는 토큰 수
 * @param tokenWindow 토큰 발급 횟수를 세는 창
 */
@ConfigurationProperties(prefix = "app.voice")
public record VoiceProperties(Boolean enabled, String url, String apiKey, String apiSecret, String roomName,
        Duration tokenTtl, Integer tokenLimit, Duration tokenWindow) {

    static final Duration MIN_TTL = Duration.ofMinutes(1);
    static final Duration MAX_TTL = Duration.ofHours(1);
    private static final Pattern ROOM = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    private static final Pattern URL = Pattern.compile("^wss?://\\S+$");

    public VoiceProperties {
        enabled = enabled != null && enabled;
        url = blankToNull(url);
        apiKey = blankToNull(apiKey);
        apiSecret = blankToNull(apiSecret);
        roomName = roomName == null || roomName.isBlank() ? "seoul-island-world" : roomName.strip();
        tokenTtl = tokenTtl == null ? Duration.ofMinutes(10) : tokenTtl;
        tokenLimit = tokenLimit == null ? 10 : tokenLimit;
        tokenWindow = tokenWindow == null ? Duration.ofMinutes(1) : tokenWindow;
        if (!ROOM.matcher(roomName).matches()) {
            throw new IllegalArgumentException("app.voice.room-name 은 영문·숫자·_·- 1~64자여야 합니다");
        }
        if (tokenTtl.compareTo(MIN_TTL) < 0 || tokenTtl.compareTo(MAX_TTL) > 0) {
            throw new IllegalArgumentException("app.voice.token-ttl 은 1분 이상 1시간 이하여야 합니다");
        }
        if (tokenLimit < 1 || tokenWindow.isNegative() || tokenWindow.isZero()) {
            throw new IllegalArgumentException("app.voice.token-limit 은 1 이상, token-window 는 0보다 커야 합니다");
        }
        if (url != null && !URL.matcher(url).matches()) {
            throw new IllegalArgumentException("app.voice.url(LIVEKIT_URL) 은 ws:// 또는 wss:// 주소여야 합니다");
        }
    }

    /** 토큰을 만들 수 있을 만큼 설정이 다 있는지 */
    public boolean configured() {
        return url != null && apiKey != null && apiSecret != null;
    }

    /** secret 이 로그·예외 메시지로 새지 않게 값은 빼고 보여 준다 */
    @Override
    public String toString() {
        return "VoiceProperties[enabled=" + enabled + ", configured=" + configured() + ", roomName=" + roomName
                + ", tokenTtl=" + tokenTtl + "]";
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }
}
