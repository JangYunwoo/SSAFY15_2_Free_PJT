package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.global.error.ApiV1Exception;

class VehicleInputCorrectionTest {
    @Test void completePngOnlyAndFixedOutputBudget() throws Exception {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(768,768,BufferedImage.TYPE_INT_RGB), "png", out);
        assertThat(VehicleInputCorrection.decodePng(Base64.getEncoder().encodeToString(out.toByteArray())))
                .isEqualTo(out.toByteArray());
        for (String invalid : new String[] { "", "not-base64", "a".repeat(4_000_001), Base64.getEncoder().encodeToString(new byte[50]) }) {
            assertThatThrownBy(() -> VehicleInputCorrection.decodePng(invalid)).isInstanceOf(ApiV1Exception.class);
        }
        out.reset(); ImageIO.write(new BufferedImage(16,16,BufferedImage.TYPE_INT_RGB), "png", out);
        assertThatThrownBy(() -> VehicleInputCorrection.decodePng(Base64.getEncoder().encodeToString(out.toByteArray())))
                .isInstanceOf(ApiV1Exception.class);
    }
}
