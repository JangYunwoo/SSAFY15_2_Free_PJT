package com.ssafy.seoulisland.learning;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import jakarta.validation.constraints.NotNull;

final class LearningDtos {
    private LearningDtos() {}

    record StartRequest(@NotNull Integer durationMinutes) {
        @JsonAnySetter
        public void unknown(String key, Object value) {
            throw new IllegalArgumentException("알 수 없는 필드: " + key);
        }
    }
}
