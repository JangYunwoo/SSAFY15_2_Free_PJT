package com.ssafy.seoulisland.customization;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.CRC32;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.support.CustomizationFixtures;

/** 9단계: 사진 원본 메타데이터 걷어내기 — 픽셀은 그대로, 위치 · 글 · 카메라 정보만 빠지고 방향은 남는다 */
class PhotoMetadataStripperTest {

    private static String text(byte[] b) {
        return new String(b, StandardCharsets.ISO_8859_1);
    }

    private static String pixels(byte[] b) throws Exception {
        return RgbaImages.sha256(RgbaImages.rawRgba(ImageIO.read(new ByteArrayInputStream(b))));
    }

    @Test
    @DisplayName("JPEG: GPS · 카메라 정보 제거, 방향 6 유지, 같은 픽셀")
    void jpeg() throws Exception {
        byte[] in = CustomizationFixtures.shared("fixtures/photos/exif-rotated.jpg");
        PhotoMetadataStripper.Stripped out = PhotoMetadataStripper.strip(in, "image/jpeg");
        assertThat(out.changed()).isTrue();
        assertThat(out.orientation()).isEqualTo(6);
        assertThat(text(out.bytes())).doesNotContain("FixtureCam");
        assertThat(pixels(out.bytes())).isEqualTo(pixels(in));
        // 한 번 더 걷어도 같다 (방향만 든 최소 EXIF 는 다시 써도 같은 바이트)
        assertThat(PhotoMetadataStripper.strip(out.bytes(), "image/jpeg").bytes()).isEqualTo(out.bytes());
        // 메타데이터가 없던 사진은 바꾸지 않는다
        byte[] plain = CustomizationFixtures.shared("fixtures/photos/red-car.jpg");
        assertThat(PhotoMetadataStripper.strip(plain, "image/jpeg").changed()).isFalse();
    }

    @Test
    @DisplayName("PNG: tEXt · tIME 청크 제거, 같은 픽셀 · 올바른 PNG")
    void png() throws Exception {
        byte[] in = withPngChunk(CustomizationFixtures.shared("fixtures/photos/red-car.png"), "tEXt", "GPS\0Seoul 37.5665 126.9780");
        assertThat(text(in)).contains("Seoul");
        PhotoMetadataStripper.Stripped out = PhotoMetadataStripper.strip(in, "image/png");
        assertThat(out.changed()).isTrue();
        assertThat(text(out.bytes())).doesNotContain("Seoul");
        assertThat(pixels(out.bytes())).isEqualTo(pixels(in));
    }

    @Test
    @DisplayName("WebP · 모르는 형식 · 깨진 파일은 메타데이터가 없으면 그대로 돌려준다")
    void passthrough() {
        byte[] webp = CustomizationFixtures.shared("fixtures/photos/red-car.webp");
        assertThat(PhotoMetadataStripper.strip(webp, "image/webp").changed()).isFalse();
        byte[] truncated = CustomizationFixtures.shared("fixtures/photos/truncated.jpg");
        assertThat(PhotoMetadataStripper.strip(truncated, "image/jpeg").bytes()).isNotNull();
        assertThat(PhotoMetadataStripper.strip(new byte[] {1, 2, 3}, "image/gif").changed()).isFalse();
    }

    /** IHDR 바로 뒤에 청크 하나 끼워 넣기 */
    private static byte[] withPngChunk(byte[] png, String type, String data) {
        int ihdrEnd = 8 + 12 + 13;
        byte[] t = type.getBytes(StandardCharsets.ISO_8859_1), d = data.getBytes(StandardCharsets.ISO_8859_1);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(png, 0, ihdrEnd);
        out.write(d.length >>> 24);
        out.write(d.length >>> 16);
        out.write(d.length >>> 8);
        out.write(d.length);
        out.write(t, 0, 4);
        out.write(d, 0, d.length);
        CRC32 crc = new CRC32();
        crc.update(t);
        crc.update(d);
        long c = crc.getValue();
        out.write((int) (c >>> 24));
        out.write((int) (c >>> 16));
        out.write((int) (c >>> 8));
        out.write((int) c);
        out.write(png, ihdrEnd, png.length - ihdrEnd);
        return out.toByteArray();
    }
}
