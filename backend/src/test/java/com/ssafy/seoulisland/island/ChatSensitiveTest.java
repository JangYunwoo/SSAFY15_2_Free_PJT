package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class ChatSensitiveTest {

    @Test
    void 전화번호와_계좌번호는_가린다() {
        for (String text : List.of("010-1234-5678", "01012345678", "010 1234 5678", "02-123-4567", "031.123.4567",
                "+82 10-1234-5678", "110-123-456789", "3333 01 2345678", "1002-123-456789")) {
            assertThat(ChatSensitive.mask("연락 " + text + " 로 줘")).as(text).isEqualTo("연락 " + ChatSensitive.MASK + " 로 줘");
        }
    }

    @Test
    void 짧은_숫자와_보통_말은_그대로() {
        for (String text : List.of("18번 출구", "1818", "2024년 10월 31일", "2024 1031", "100만원 벌었어", "레벨 99",
                "12:30에 만나", "시즌1 보상", "안녕하세요")) {
            assertThat(ChatSensitive.mask(text)).as(text).isEqualTo(text);
        }
        assertThat(ChatSensitive.mask(null)).isNull();
    }
}
