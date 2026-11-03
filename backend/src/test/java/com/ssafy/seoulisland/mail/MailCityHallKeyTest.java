package com.ssafy.seoulisland.mail;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 민원실 메일 판정: dedupe_key 없는(null) 메일도 오류 없이 "아님" (2026-11-03: Set.of contains(null) NPE → 메일 보내는 요청 500) */
class MailCityHallKeyTest {

    @Test
    void mails_without_a_dedupe_key_are_not_city_hall_mails_and_do_not_throw() {
        assertThat(MailService.cityHall(null)).isFalse();
        assertThat(MailService.cityHall("loan:reminder:x")).isFalse();
        assertThat(MailService.cityHall(MailService.STARTER_FUND_KEY)).isTrue();
        for (String key : MailService.CITY_HALL_KEYS) assertThat(MailService.cityHall(key)).isTrue();
    }
}
