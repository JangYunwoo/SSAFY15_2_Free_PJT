package com.ssafy.seoulisland.farm;

import java.security.SecureRandom;
import java.util.random.RandomGenerator;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class FarmConfig {
    /** 희귀 작물 판정용. 테스트는 같은 이름의 @Primary 빈으로 바꿔 희귀 / 일반을 강제한다. */
    @Bean
    RandomGenerator farmRandom() { return new SecureRandom(); }
}
