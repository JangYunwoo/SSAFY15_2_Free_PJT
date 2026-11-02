package com.ssafy.seoulisland.mail;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** dedupeKey 없는 메일(관리자 닉네임 · 비밀번호 안내 등)이 민원실 판정에서 NPE 로 500 이 나던 것 */
class MailCityHallKeyTest {
    @Test
    void mail_without_dedupe_key_is_not_a_city_hall_mail() {
        assertThat(MailService.cityHall(null)).isFalse();
        assertThat(MailService.cityHall("admin:nickname")).isFalse();
        assertThat(MailService.cityHall(MailService.STARTER_FUND_KEY)).isTrue();
    }
}
