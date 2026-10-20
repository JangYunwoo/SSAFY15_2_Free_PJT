package com.ssafy.seoulisland.generation.upload;

import java.util.Optional;

/**
 * 이미지의 실제 형식과 크기를 바이트 머리글만 보고 알아낸다.
 *
 * <p>이미지를 디코딩하지 않는다. 디코딩하면 작은 파일이 거대한 비트맵으로 부풀어
 * 메모리를 터뜨릴 수 있고(decompression bomb), 해상도 상한을 "검사하기 전에" 이미
 * 메모리를 쓰게 된다. 머리글만 읽으면 픽셀 수를 먼저 알고 나서 거부할 수 있다.
 *
 * <p>클라이언트가 보낸 Content-Type 은 믿지 않는다. 여기서 알아낸 형식이 정본이고,
 * 선언한 MIME 과 다르면 finalize 가 거부한다.
 *
 * <p>지원 형식은 MVP 3 입력 이미지로 허용된 PNG · JPEG · WebP 뿐이다
 * (docs/mvp3 2단계). 그 밖의 형식은 빈 값을 돌려주고 호출자가 거부한다.
 */
public final class ImageProbe {

    /** 머리글만 보므로 이 정도면 세 형식 모두 판별된다. JPEG 은 더 필요할 수 있어 전체를 받는다. */
    private static final int MIN_HEADER = 16;

    private ImageProbe() {
    }

    /** 판별 결과. {@code mimeType} 은 선언값이 아니라 실제 바이트에서 나온 값이다. */
    public record Probed(String mimeType, int widthPx, int heightPx) {

        public long pixels() {
            return (long) widthPx * (long) heightPx;
        }
    }

    public static Optional<Probed> probe(byte[] bytes) {
        if (bytes == null || bytes.length < MIN_HEADER) {
            return Optional.empty();
        }
        if (isPng(bytes)) {
            return png(bytes);
        }
        if (isJpeg(bytes)) {
            return jpeg(bytes);
        }
        if (isWebp(bytes)) {
            return webp(bytes);
        }
        return Optional.empty();
    }

    // --- PNG ---------------------------------------------------------------

    private static final byte[] PNG_SIGNATURE = {
            (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A
    };

    private static boolean isPng(byte[] b) {
        return startsWith(b, PNG_SIGNATURE);
    }

    /** 서명 8바이트 다음이 반드시 IHDR 청크이고, 그 안에 가로·세로가 빅엔디언으로 들어 있다. */
    private static Optional<Probed> png(byte[] b) {
        if (b.length < 24 || b[12] != 'I' || b[13] != 'H' || b[14] != 'D' || b[15] != 'R') {
            return Optional.empty();
        }
        int width = readIntBe(b, 16);
        int height = readIntBe(b, 20);
        return sized("image/png", width, height);
    }

    // --- JPEG --------------------------------------------------------------

    private static boolean isJpeg(byte[] b) {
        return (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8;
    }

    /**
     * SOF(Start Of Frame) 표시를 찾을 때까지 세그먼트를 건너뛴다.
     * SOF 안에 세로·가로가 순서대로 들어 있다.
     */
    private static Optional<Probed> jpeg(byte[] b) {
        int i = 2;
        while (i + 1 < b.length) {
            if ((b[i] & 0xFF) != 0xFF) {
                i++;                       // 채움 바이트. 표시 시작을 다시 찾는다.
                continue;
            }
            int marker = b[i + 1] & 0xFF;
            if (marker == 0xFF) {
                i++;                       // 0xFF 가 여러 개 이어질 수 있다
                continue;
            }
            if (marker == 0xD8 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
                i += 2;                    // 길이 없는 표시
                continue;
            }
            if (marker == 0xD9 || marker == 0xDA) {
                return Optional.empty();   // 이미지 데이터 시작 전에 SOF 가 없었다
            }
            if (i + 3 >= b.length) {
                return Optional.empty();
            }
            int length = ((b[i + 2] & 0xFF) << 8) | (b[i + 3] & 0xFF);
            if (length < 2) {
                return Optional.empty();
            }
            if (isStartOfFrame(marker)) {
                if (i + 9 > b.length) {
                    return Optional.empty();
                }
                int height = ((b[i + 5] & 0xFF) << 8) | (b[i + 6] & 0xFF);
                int width = ((b[i + 7] & 0xFF) << 8) | (b[i + 8] & 0xFF);
                return sized("image/jpeg", width, height);
            }
            i += 2 + length;
        }
        return Optional.empty();
    }

    /** SOF0~SOF15 중 허프만 테이블(C4)·산술 테이블(CC)·예약(C8)은 뺀다. */
    private static boolean isStartOfFrame(int marker) {
        return marker >= 0xC0 && marker <= 0xCF
                && marker != 0xC4 && marker != 0xC8 && marker != 0xCC;
    }

    // --- WebP --------------------------------------------------------------

    private static boolean isWebp(byte[] b) {
        return b.length >= 16
                && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P';
    }

    /** VP8(손실) · VP8L(무손실) · VP8X(확장) 세 가지 모두 크기 위치가 다르다. */
    private static Optional<Probed> webp(byte[] b) {
        String chunk = new String(b, 12, 4, java.nio.charset.StandardCharsets.US_ASCII);
        return switch (chunk) {
            case "VP8 " -> webpLossy(b);
            case "VP8L" -> webpLossless(b);
            case "VP8X" -> webpExtended(b);
            default -> Optional.empty();
        };
    }

    private static Optional<Probed> webpLossy(byte[] b) {
        // 23~25 에 키프레임 시작 코드 9D 01 2A 가 있고 그 뒤 2바이트씩 가로·세로(상위 2비트는 배율)
        if (b.length < 30
                || (b[23] & 0xFF) != 0x9D || (b[24] & 0xFF) != 0x01 || (b[25] & 0xFF) != 0x2A) {
            return Optional.empty();
        }
        int width = (((b[27] & 0xFF) << 8) | (b[26] & 0xFF)) & 0x3FFF;
        int height = (((b[29] & 0xFF) << 8) | (b[28] & 0xFF)) & 0x3FFF;
        return sized("image/webp", width, height);
    }

    private static Optional<Probed> webpLossless(byte[] b) {
        if (b.length < 25 || (b[20] & 0xFF) != 0x2F) {
            return Optional.empty();
        }
        int bits = (b[21] & 0xFF)
                | ((b[22] & 0xFF) << 8)
                | ((b[23] & 0xFF) << 16)
                | ((b[24] & 0xFF) << 24);
        int width = (bits & 0x3FFF) + 1;
        int height = ((bits >>> 14) & 0x3FFF) + 1;
        return sized("image/webp", width, height);
    }

    private static Optional<Probed> webpExtended(byte[] b) {
        if (b.length < 30) {
            return Optional.empty();
        }
        int width = readIntLe24(b, 24) + 1;
        int height = readIntLe24(b, 27) + 1;
        return sized("image/webp", width, height);
    }

    // --- 공통 --------------------------------------------------------------

    private static Optional<Probed> sized(String mimeType, int width, int height) {
        if (width <= 0 || height <= 0) {
            return Optional.empty();
        }
        return Optional.of(new Probed(mimeType, width, height));
    }

    private static boolean startsWith(byte[] bytes, byte[] prefix) {
        if (bytes.length < prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if (bytes[i] != prefix[i]) {
                return false;
            }
        }
        return true;
    }

    private static int readIntBe(byte[] b, int offset) {
        return ((b[offset] & 0xFF) << 24)
                | ((b[offset + 1] & 0xFF) << 16)
                | ((b[offset + 2] & 0xFF) << 8)
                | (b[offset + 3] & 0xFF);
    }

    private static int readIntLe24(byte[] b, int offset) {
        return (b[offset] & 0xFF)
                | ((b[offset + 1] & 0xFF) << 8)
                | ((b[offset + 2] & 0xFF) << 16);
    }
}
