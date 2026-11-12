package com.ssafy.seoulisland.generation;

import java.util.Locale;
import java.util.Optional;

/**
 * 생성 작업의 모드 (AI 자동차 2단계). {@code ck_generation_job_mode} CHECK 값과 1:1 로 맞춘다.
 *
 * <p>지금은 세 모드 모두 같은 Hunyuan 파이프라인을 쓴다. 모드를 작업에 못 박아 두는 이유는 다음 단계에서
 * 모드마다 다른 보정 모델을 붙이고, 모드별 성공률 · 시간을 비교하기 위해서다.
 */
public enum GenerationMode {

    /** 기존 화면 · 기존 클라이언트(mode 를 보내지 않음) · 운영자 작업. 신규 베타 UI 에서는 고를 수 없다. */
    LEGACY,

    /** 손그림 · 직접 만든 자동차 그림 → 게임 디자인 자동차 (베타) */
    GAME_DESIGN,

    /** 실제 자동차 사진 → 실사 형태 자동차 (베타) */
    REALISTIC_PHOTO;

    /** 베타 대상만 고를 수 있는 모드인가 */
    public boolean isV2() {
        return this != LEGACY;
    }

    /** 분석 이벤트 · 로그용 소문자 이름 (game_design 등) */
    public String wireName() {
        return name().toLowerCase(Locale.ROOT);
    }

    /**
     * 클라이언트가 보낸 문자열을 해석한다. 비우면 LEGACY, 모르는 값이면 비어 있다.
     * 대소문자 · 앞뒤 공백만 너그럽게 받고, 그 밖에는 정확히 맞아야 한다.
     */
    public static Optional<GenerationMode> parse(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.of(LEGACY);
        }
        String value = raw.trim().toUpperCase(Locale.ROOT);
        for (GenerationMode mode : values()) {
            if (mode.name().equals(value)) {
                return Optional.of(mode);
            }
        }
        return Optional.empty();
    }
}
