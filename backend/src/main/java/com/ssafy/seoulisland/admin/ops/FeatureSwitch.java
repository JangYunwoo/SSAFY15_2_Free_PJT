package com.ssafy.seoulisland.admin.ops;

import java.util.Arrays;
import java.util.Optional;

/**
 * 운영 기능 스위치 목록 (9번 2-d). DB({@code feature_switches}) 에 행이 없으면 {@link #defaultOn()}.
 * 새 스위치는 여기에 더하고, 막는 곳에서 {@link FeatureSwitches#require(FeatureSwitch)} 를 부른다.
 */
public enum FeatureSwitch {

    ROOM_SOCCER("soccer", "축구 새 방 · 새 참가", "지금은 축구 게임에 새로 들어갈 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    ROOM_SURVIVAL("survival", "서바이벌 새 방 · 새 참가", "지금은 서바이벌에 새로 들어갈 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    ROOM_DUCKBOAT("duckboat", "오리배 새 방 · 새 참가", "지금은 오리배에 새로 들어갈 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    ROOM_KART("kart", "카트 새 방 · 새 참가", "지금은 카트 레이스에 새로 들어갈 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    ROOM_RACING("racing", "레이싱 리그 새 방 · 새 참가", "지금은 레이싱에 새로 들어갈 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    ROOM_BATTLE("battle", "배틀로얄 새 방 · 새 참가", "지금은 배틀로얄에 새로 들어갈 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    GENERATION_SUBMIT(null, "새 AI 생성 작업 제출", "지금은 새로 만들 수 없어요. 잠시 뒤 다시 시도해 주세요."),
    MARKET_TRADE(null, "마켓 등록 · 구매", "지금은 마켓 거래를 잠시 멈췄어요. 잠시 뒤 다시 시도해 주세요."),
    CASINO(null, "카지노 새 판 (진행 중 판 · 나가기 · 칩 바꾸기는 그대로)", "지금은 카지노 새 판을 잠시 멈췄어요. 잠시 뒤 다시 시도해 주세요.");

    /** 방 스위치면 게임 이름 ({@code RoomHub.Spec.game()} 과 같은 값) */
    private final String game;
    private final String description;
    private final String defaultMessage;

    FeatureSwitch(String game, String description, String defaultMessage) {
        this.game = game;
        this.description = description;
        this.defaultMessage = defaultMessage;
    }

    /** 처음 목록은 모두 켜짐 */
    public boolean defaultOn() {
        return true;
    }

    public String description() {
        return description;
    }

    public String defaultMessage() {
        return defaultMessage;
    }

    public static Optional<FeatureSwitch> parse(String code) {
        return Arrays.stream(values()).filter(s -> s.name().equals(code)).findFirst();
    }

    /** 게임방 스위치 (모르는 게임은 없음) */
    public static Optional<FeatureSwitch> forGame(String game) {
        return Arrays.stream(values()).filter(s -> s.game != null && s.game.equals(game)).findFirst();
    }
}
