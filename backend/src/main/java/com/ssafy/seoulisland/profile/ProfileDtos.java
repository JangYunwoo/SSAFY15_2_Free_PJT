package com.ssafy.seoulisland.profile;

import tools.jackson.databind.JsonNode;

/**
 * 게임 저장 데이터 API 응답.
 *
 * <p>요청({@code PATCH})은 DTO 가 아니라 {@link JsonNode} 로 그대로 받는다. "키가 없음"(그대로 둠)과
 * "키가 null"(지움)을 구분해야 하는데, 레코드로 받으면 둘 다 null 이 되어 구분할 수 없다.
 */
public final class ProfileDtos {

    private ProfileDtos() {
    }

    /**
     * {@code GET /api/v1/me/profile} · {@code PATCH} 응답.
     *
     * @param look     꾸미기. 아직 없으면 null
     * @param best     최고 기록 객체
     * @param dex      도감 객체
     * @param house    집 배치 배열
     * @param settings 설정 객체
     * @param position {@code {"x","z","ry"}}. 저장한 적이 없으면 null
     */
    public record ProfileResponse(
            JsonNode look,
            JsonNode best,
            JsonNode dex,
            JsonNode house,
            JsonNode settings,
            JsonNode position) {
    }
}
