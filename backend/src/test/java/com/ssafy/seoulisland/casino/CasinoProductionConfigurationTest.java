package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.Map;
import java.util.Properties;

import org.junit.jupiter.api.Test;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.MutablePropertySources;
import org.springframework.core.env.PropertiesPropertySource;
import org.springframework.core.env.PropertySourcesPropertyResolver;

class CasinoProductionConfigurationTest {
    @Test
    void productionCasinoIsEnabledByDefault() throws IOException {
        assertThat(enabledWithOverride(null)).isTrue();
    }

    @Test
    void productionCasinoCanStillBeDisabledExplicitly() throws IOException {
        assertThat(enabledWithOverride("false")).isFalse();
    }

    private boolean enabledWithOverride(String override) throws IOException {
        var properties = new Properties();
        try (var input = getClass().getClassLoader().getResourceAsStream("application-prod.properties")) {
            assertThat(input).isNotNull();
            properties.load(input);
        }
        var sources = new MutablePropertySources();
        sources.addLast(new PropertiesPropertySource("prod", properties));
        if (override != null) sources.addFirst(new MapPropertySource("override", Map.of("CASINO_ENABLED", override)));
        return Boolean.TRUE.equals(new PropertySourcesPropertyResolver(sources).getProperty("app.casino.enabled", Boolean.class));
    }
}
