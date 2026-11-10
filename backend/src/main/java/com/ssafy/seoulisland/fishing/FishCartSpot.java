package com.ssafy.seoulisland.fishing;

import java.io.IOException;
import java.io.InputStream;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 강원 아일랜드(카지노섬) 생선 판매 카트 자리 (shared/fishCart.json — 프론트 gangwonFishCart.js 와 같은 파일).
 * 카트 앞에서도 노량진 수산시장 매입상과 똑같이 생선을 판다 ({@link FishingMarketService#sell}).
 */
@Component
public class FishCartSpot {
    private final double x;
    private final double z;
    private final double sellRadius;

    public FishCartSpot() {
        this(read());
    }

    FishCartSpot(JsonNode json) {
        this.x = json.path("x").asDouble(Double.NaN);
        this.z = json.path("z").asDouble(Double.NaN);
        this.sellRadius = json.path("sellRadius").asDouble(0);
        if (!Double.isFinite(x) || !Double.isFinite(z) || !(sellRadius > 0 && sellRadius <= 10))
            throw new IllegalStateException("fishCart.json: x · z · sellRadius(0~10) 가 필요해요");
    }

    public double x() { return x; }

    public double z() { return z; }

    public double sellRadius() { return sellRadius; }

    private static JsonNode read() {
        try (InputStream in = new ClassPathResource("fishCart.json").getInputStream()) {
            return JsonMapper.builder().build().readTree(in);
        } catch (IOException e) {
            throw new IllegalStateException("fishCart.json 을 읽지 못했어요", e);
        }
    }
}
