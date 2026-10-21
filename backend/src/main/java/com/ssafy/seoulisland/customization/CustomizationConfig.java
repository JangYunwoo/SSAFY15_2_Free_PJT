package com.ssafy.seoulisland.customization;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import tools.jackson.databind.json.JsonMapper;

/** 차량 꾸미기 공통 계약과 validator. 계약 파일은 기동 때 한 번 읽는다. */
@Configuration
public class CustomizationConfig {

    @Bean
    public CustomizationContract customizationContract(JsonMapper json) {
        return CustomizationContract.load(json);
    }

    @Bean
    public CustomizationValidator customizationValidator(CustomizationContract contract, JsonMapper json) {
        return new CustomizationValidator(contract, json);
    }
}
