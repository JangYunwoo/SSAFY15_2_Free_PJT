package com.ssafy.seoulisland.casino;

import java.security.SecureRandom;
import java.util.List;
import org.springframework.stereotype.Component;

@Component
public class CasinoSlotDraw {
    private final SecureRandom random = new SecureRandom();

    public List<Integer> next() {
        return List.of(random.nextInt(10), random.nextInt(10), random.nextInt(10));
    }
}
