package com.ssafy.seoulisland.generation.upload;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Optional;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 이미지 머리글 판별기.
 *
 * <p>선언한 Content-Type 이 아니라 실제 바이트가 형식을 정한다는 것, 그리고 디코딩 없이
 * 크기를 읽는다는 것이 이 클래스의 계약이다. 둘 다 업로드 검사의 보안 경계다.
 */
class ImageProbeTest {

    @Test
    @DisplayName("진짜 PNG 의 형식과 크기를 읽는다")
    void 실제_PNG를_읽는다() throws Exception {
        byte[] png = encode("png", 37, 19);

        ImageProbe.Probed probed = ImageProbe.probe(png).orElseThrow();

        assertThat(probed.mimeType()).isEqualTo("image/png");
        assertThat(probed.widthPx()).isEqualTo(37);
        assertThat(probed.heightPx()).isEqualTo(19);
    }

    @Test
    @DisplayName("진짜 JPEG 의 형식과 크기를 읽는다")
    void 실제_JPEG를_읽는다() throws Exception {
        byte[] jpeg = encode("jpg", 64, 48);

        ImageProbe.Probed probed = ImageProbe.probe(jpeg).orElseThrow();

        assertThat(probed.mimeType()).isEqualTo("image/jpeg");
        assertThat(probed.widthPx()).isEqualTo(64);
        assertThat(probed.heightPx()).isEqualTo(48);
    }

    @Test
    @DisplayName("무손실 WebP 의 크기를 읽는다")
    void 무손실_WebP를_읽는다() {
        byte[] webp = losslessWebp(100, 60);

        ImageProbe.Probed probed = ImageProbe.probe(webp).orElseThrow();

        assertThat(probed.mimeType()).isEqualTo("image/webp");
        assertThat(probed.widthPx()).isEqualTo(100);
        assertThat(probed.heightPx()).isEqualTo(60);
    }

    @Test
    @DisplayName("확장 WebP 의 캔버스 크기를 읽는다")
    void 확장_WebP를_읽는다() {
        byte[] webp = extendedWebp(800, 600);

        ImageProbe.Probed probed = ImageProbe.probe(webp).orElseThrow();

        assertThat(probed.mimeType()).isEqualTo("image/webp");
        assertThat(probed.widthPx()).isEqualTo(800);
        assertThat(probed.heightPx()).isEqualTo(600);
    }

    @Test
    @DisplayName("파일을 디코딩하지 않으므로 머리글이 큰 크기를 말해도 그대로 읽는다")
    void 압축폭탄을_디코딩하지_않는다() {
        // 20000x20000 = 4억 픽셀. 디코딩하면 1.6GB 가 필요하지만 머리글만 읽으므로 즉시 끝난다.
        byte[] tinyFileHugeHeader = pngHeader(20000, 20000);

        ImageProbe.Probed probed = ImageProbe.probe(tinyFileHugeHeader).orElseThrow();

        assertThat(tinyFileHugeHeader.length).isLessThan(64);
        assertThat(probed.pixels()).isEqualTo(400_000_000L);
    }

    @Test
    @DisplayName("이미지가 아닌 내용은 판별하지 않는다")
    void 이미지가_아니면_빈값() {
        assertThat(ImageProbe.probe("이건 그냥 글자입니다. 이미지가 아닙니다.".getBytes(StandardCharsets.UTF_8))).isEmpty();
        assertThat(ImageProbe.probe(new byte[] {'G', 'I', 'F', '8', '9', 'a', 1, 0, 1, 0, 0, 0, 0, 0, 0, 0})).isEmpty();
        assertThat(ImageProbe.probe(new byte[0])).isEmpty();
        assertThat(ImageProbe.probe(null)).isEmpty();
    }

    @Test
    @DisplayName("PNG 서명만 있고 IHDR 이 없으면 거부한다")
    void 깨진_PNG는_빈값() {
        byte[] broken = new byte[] {
                (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A,
                0, 0, 0, 13, 'J', 'U', 'N', 'K', 0, 0, 0, 1, 0, 0, 0, 1
        };

        Optional<ImageProbe.Probed> probed = ImageProbe.probe(broken);

        assertThat(probed).isEmpty();
    }

    @Test
    @DisplayName("JPEG 이 SOF 없이 끝나면 거부한다")
    void SOF가_없는_JPEG는_빈값() {
        byte[] noFrame = new byte[] {
                (byte) 0xFF, (byte) 0xD8,                                   // SOI
                (byte) 0xFF, (byte) 0xE0, 0, 4, 0, 0,                       // APP0 (길이 4)
                (byte) 0xFF, (byte) 0xD9, 0, 0, 0, 0, 0, 0                  // EOI
        };

        assertThat(ImageProbe.probe(noFrame)).isEmpty();
    }

    @Test
    @DisplayName("WebP 껍데기만 있고 알 수 없는 청크면 거부한다")
    void 알수없는_WebP청크는_빈값() {
        byte[] bytes = new byte[32];
        System.arraycopy("RIFF".getBytes(StandardCharsets.US_ASCII), 0, bytes, 0, 4);
        System.arraycopy("WEBP".getBytes(StandardCharsets.US_ASCII), 0, bytes, 8, 4);
        System.arraycopy("XXXX".getBytes(StandardCharsets.US_ASCII), 0, bytes, 12, 4);

        assertThat(ImageProbe.probe(bytes)).isEmpty();
    }

    // --- 픽스처 -------------------------------------------------------------

    private static byte[] encode(String format, int width, int height) throws Exception {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (!ImageIO.write(image, format, out)) {
            throw new IllegalStateException(format + " 인코더를 찾지 못했습니다");
        }
        return out.toByteArray();
    }

    /** 머리글만 있는 PNG. 디코딩하지 않는다는 것을 보이기 위한 픽스처다. */
    private static byte[] pngHeader(int width, int height) {
        ByteBuffer buffer = ByteBuffer.allocate(24);
        buffer.put(new byte[] {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
        buffer.putInt(13);
        buffer.put("IHDR".getBytes(StandardCharsets.US_ASCII));
        buffer.putInt(width);
        buffer.putInt(height);
        return buffer.array();
    }

    /** VP8L(무손실) WebP: 가로·세로가 각각 14비트로 눌려 들어간다. */
    private static byte[] losslessWebp(int width, int height) {
        byte[] bytes = new byte[32];
        System.arraycopy("RIFF".getBytes(StandardCharsets.US_ASCII), 0, bytes, 0, 4);
        System.arraycopy("WEBP".getBytes(StandardCharsets.US_ASCII), 0, bytes, 8, 4);
        System.arraycopy("VP8L".getBytes(StandardCharsets.US_ASCII), 0, bytes, 12, 4);
        bytes[20] = 0x2F;
        int bits = ((width - 1) & 0x3FFF) | (((height - 1) & 0x3FFF) << 14);
        bytes[21] = (byte) (bits & 0xFF);
        bytes[22] = (byte) ((bits >>> 8) & 0xFF);
        bytes[23] = (byte) ((bits >>> 16) & 0xFF);
        bytes[24] = (byte) ((bits >>> 24) & 0xFF);
        return bytes;
    }

    /** VP8X(확장) WebP: 캔버스 크기가 3바이트 리틀엔디언으로 들어간다. */
    private static byte[] extendedWebp(int width, int height) {
        byte[] bytes = new byte[32];
        System.arraycopy("RIFF".getBytes(StandardCharsets.US_ASCII), 0, bytes, 0, 4);
        System.arraycopy("WEBP".getBytes(StandardCharsets.US_ASCII), 0, bytes, 8, 4);
        System.arraycopy("VP8X".getBytes(StandardCharsets.US_ASCII), 0, bytes, 12, 4);
        writeLe24(bytes, 24, width - 1);
        writeLe24(bytes, 27, height - 1);
        return bytes;
    }

    private static void writeLe24(byte[] bytes, int offset, int value) {
        bytes[offset] = (byte) (value & 0xFF);
        bytes[offset + 1] = (byte) ((value >>> 8) & 0xFF);
        bytes[offset + 2] = (byte) ((value >>> 16) & 0xFF);
    }
}
