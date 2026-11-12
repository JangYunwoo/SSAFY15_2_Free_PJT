package com.ssafy.seoulisland.vehicle;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** 애플리케이션에 {@code @ConfigurationPropertiesScan} 이 없어 설정 레코드를 직접 등록한다. */
@Configuration
@EnableConfigurationProperties({VehicleCreationProperties.class, VehicleAiV2Properties.class})
public class VehicleCreationConfig {
}
