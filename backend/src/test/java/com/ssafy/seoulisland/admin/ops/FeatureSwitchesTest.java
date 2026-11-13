package com.ssafy.seoulisland.admin.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 기능 스위치 읽기: 행 없음 · 만료 지남 → 기본값, DB 오류 → 마지막 값, 확인은 메모리만 (9번 2-d). */
class FeatureSwitchesTest {

    @Test
    @DisplayName("행이 없으면 코드 기본값(켜짐)")
    void 행_없음() {
        FeatureSwitches f = new FakeSwitchDb().switches();
        for (FeatureSwitch s : FeatureSwitch.values()) {
            assertThat(f.isOn(s)).as(s.name()).isTrue();
        }
    }

    @Test
    @DisplayName("꺼진 행 → 꺼짐 · 503 FEATURE_DISABLED details {code, message}, 안내문 없으면 기본 문구")
    void 꺼짐() {
        FakeSwitchDb db = new FakeSwitchDb().off(FeatureSwitch.MARKET_TRADE, "마켓 점검 중이에요").off(FeatureSwitch.CASINO, null);
        FeatureSwitches f = db.switches();
        assertThat(f.isOn(FeatureSwitch.MARKET_TRADE)).isFalse();
        assertThatThrownBy(() -> f.require(FeatureSwitch.MARKET_TRADE)).isInstanceOfSatisfying(ApiV1Exception.class, e -> {
            assertThat(e.code()).isEqualTo(ErrorCode.FEATURE_DISABLED);
            assertThat(e.code().status().value()).isEqualTo(503);
            assertThat(e.getMessage()).isEqualTo("마켓 점검 중이에요");
            assertThat(e.details()).isEqualTo(Map.of("code", "MARKET_TRADE", "message", "마켓 점검 중이에요"));
        });
        assertThat(f.message(FeatureSwitch.CASINO)).isEqualTo(FeatureSwitch.CASINO.defaultMessage());
        f.require(FeatureSwitch.GENERATION_SUBMIT); // 다른 스위치는 그대로
    }

    @Test
    @DisplayName("만료 시각이 지나면 다시 읽지 않아도 기본값으로 돌아간다")
    void 만료() {
        Instant at = Instant.parse("2026-11-01T00:10:00Z");
        FakeSwitchDb db = new FakeSwitchDb();
        db.rows.add(new FakeSwitchDb.Row("ROOM_SOCCER", false, at, null));
        FeatureSwitches f = db.switches();
        f.clock(Clock.fixed(at.minusSeconds(1), ZoneOffset.UTC));
        assertThat(f.isOn(FeatureSwitch.ROOM_SOCCER)).isFalse();
        f.clock(Clock.fixed(at, ZoneOffset.UTC));
        assertThat(f.isOn(FeatureSwitch.ROOM_SOCCER)).isTrue();
    }

    @Test
    @DisplayName("DB 읽기 실패 → 마지막 값 유지, 다시 붙으면 새 값")
    void DB_오류() {
        FakeSwitchDb db = new FakeSwitchDb().off(FeatureSwitch.ROOM_KART, null);
        FeatureSwitches f = db.switches();
        db.failing = true;
        db.on(FeatureSwitch.ROOM_KART);
        f.refresh();
        assertThat(f.isOn(FeatureSwitch.ROOM_KART)).as("실패한 읽기는 무시").isFalse();
        db.failing = false;
        f.refresh();
        assertThat(f.isOn(FeatureSwitch.ROOM_KART)).isTrue();
    }

    @Test
    @DisplayName("확인(isOn · require)은 DB 를 읽지 않는다 (tick 스레드에서 불러도 안전) · 모르는 행은 무시")
    void 메모리만() {
        FakeSwitchDb db = new FakeSwitchDb();
        db.rows.add(new FakeSwitchDb.Row("OLD_REMOVED_SWITCH", false, null, null));
        FeatureSwitches f = db.switches();
        int reads = db.reads.get();
        for (int i = 0; i < 1000; i++) {
            f.isOn(FeatureSwitch.ROOM_BATTLE);
            f.require(FeatureSwitch.ROOM_SURVIVAL);
        }
        assertThat(db.reads.get()).isEqualTo(reads);
    }

    @Test
    @DisplayName("게임방 스위치는 RoomHub 게임 이름과 짝이 맞는다")
    void 게임_짝() {
        assertThat(FeatureSwitch.forGame("soccer")).contains(FeatureSwitch.ROOM_SOCCER);
        assertThat(FeatureSwitch.forGame("survival")).contains(FeatureSwitch.ROOM_SURVIVAL);
        assertThat(FeatureSwitch.forGame("duckboat")).contains(FeatureSwitch.ROOM_DUCKBOAT);
        assertThat(FeatureSwitch.forGame("kart")).contains(FeatureSwitch.ROOM_KART);
        assertThat(FeatureSwitch.forGame("racing")).contains(FeatureSwitch.ROOM_RACING);
        assertThat(FeatureSwitch.forGame("battle")).contains(FeatureSwitch.ROOM_BATTLE);
        assertThat(FeatureSwitch.forGame("fishing")).isEmpty();
    }

    @Test
    @DisplayName("카지노 새 판 입구만 막는 주소 (진행 중 · 나가기 · 칩 바꾸기는 통과)")
    void 카지노_입구() {
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/blackjack/rooms")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/poker/rooms/abc/join")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/marble/rooms")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/marble/rooms/abc/join")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/marble/rooms/abc/actions")).isFalse();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/marble/rooms/abc/leave")).isFalse();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/slots/spins")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/spins")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/lounge/enter")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/roulette/wheel/bets")).isTrue();
        assertThat(CasinoSwitchFilter.newGame("GET", "/api/v1/casino/blackjack/rooms")).isFalse();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/blackjack/leave")).isFalse();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/blackjack/actions")).isFalse();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/poker/rooms/abc/leave")).isFalse();
        assertThat(CasinoSwitchFilter.newGame("POST", "/api/v1/casino/chips/exchange")).isFalse();
    }
}
