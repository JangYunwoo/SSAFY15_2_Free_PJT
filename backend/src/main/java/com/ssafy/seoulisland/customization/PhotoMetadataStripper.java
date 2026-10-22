package com.ssafy.seoulisland.customization;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Set;
import java.util.zip.CRC32;

/**
 * 자동차 사진 원본에서 EXIF · GPS · XMP · IPTC · 글 메타데이터를 걷어낸다 (로드맵 9단계).
 *
 * <p>픽셀은 다시 압축하지 않는다 — 메타데이터 블록만 빼고 나머지 바이트를 그대로 잇는다 (화질 · 분석 결과 불변).
 * 방향(EXIF Orientation)만은 남긴다: 워커가 사진을 바로 세운 뒤 분석하므로, 없애면 옆으로 누운 사진을 분석하게 된다.
 * 방향은 태그 하나뿐인 최소 EXIF 로 다시 쓴다 (위치 · 카메라 · 시각 정보 없음).
 *
 * <ul>
 * <li>JPEG: APP1(Exif · XMP) · APP3~APP13 · APP15 · COM 제거, APP0(JFIF) · APP2(ICC) · APP14(Adobe) 유지
 * <li>PNG: eXIf · tEXt · zTXt · iTXt · tIME 제거 (방향이 1 이 아니면 최소 eXIf 로 다시)
 * <li>WebP: EXIF · XMP 청크 제거 (방향이 1 이 아니면 최소 EXIF), VP8X 플래그 · RIFF 크기 고침
 * </ul>
 * 모르는 형식이거나 구조가 깨졌으면 원본을 그대로 돌려준다 (호출한 쪽이 디코드 검사를 이미 거쳤다).
 */
public final class PhotoMetadataStripper {

    private PhotoMetadataStripper() {
    }

    /** 걷어낸 결과. changed=false 면 bytes 는 원본 그대로 */
    public record Stripped(byte[] bytes, boolean changed, int orientation) {
    }

    public static Stripped strip(byte[] in, String mimeType) {
        try {
            return switch (mimeType) {
                case "image/jpeg" -> jpeg(in);
                case "image/png" -> png(in);
                case "image/webp" -> webp(in);
                default -> new Stripped(in, false, 1);
            };
        } catch (RuntimeException e) {
            return new Stripped(in, false, 1);
        }
    }

    // --- JPEG ---------------------------------------------------------------

    private static final Set<Integer> JPEG_KEEP_APP = Set.of(0xE0, 0xE2, 0xEE);

    private static Stripped jpeg(byte[] in) {
        if (in.length < 4 || (in[0] & 0xFF) != 0xFF || (in[1] & 0xFF) != 0xD8) {
            return new Stripped(in, false, 1);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(in.length);
        out.write(0xFF);
        out.write(0xD8);
        int orientation = 1;
        boolean changed = false;
        int i = 2;
        while (i + 4 <= in.length) {
            if ((in[i] & 0xFF) != 0xFF) {
                return new Stripped(in, false, 1);
            }
            int marker = in[i + 1] & 0xFF;
            if (marker == 0xDA) { // 스캔 시작: 그 뒤는 그대로
                out.write(in, i, in.length - i);
                break;
            }
            int length = ((in[i + 2] & 0xFF) << 8) | (in[i + 3] & 0xFF);
            if (length < 2 || i + 2 + length > in.length) {
                return new Stripped(in, false, 1);
            }
            boolean app = marker >= 0xE0 && marker <= 0xEF;
            boolean drop = marker == 0xFE || (app && !JPEG_KEEP_APP.contains(marker));
            if (marker == 0xE1 && startsWith(in, i + 4, "Exif\0\0")) {
                orientation = orientation(in, i + 10, i + 2 + length);
            }
            if (drop) {
                changed = true;
            } else {
                out.write(in, i, 2 + length);
            }
            i += 2 + length;
        }
        if (!changed) {
            return new Stripped(in, false, orientation);
        }
        byte[] stripped = out.toByteArray();
        if (orientation != 1) { // SOI 바로 뒤(JFIF 가 있으면 그 뒤)에 최소 EXIF
            byte[] tiff = minimalTiff(orientation);
            byte[] app1 = new byte[4 + 6 + tiff.length];
            app1[0] = (byte) 0xFF;
            app1[1] = (byte) 0xE1;
            int len = app1.length - 2;
            app1[2] = (byte) (len >> 8);
            app1[3] = (byte) len;
            System.arraycopy("Exif\0\0".getBytes(StandardCharsets.ISO_8859_1), 0, app1, 4, 6);
            System.arraycopy(tiff, 0, app1, 10, tiff.length);
            int at = 2;
            if ((stripped[2] & 0xFF) == 0xFF && (stripped[3] & 0xFF) == 0xE0) {
                at += 2 + (((stripped[4] & 0xFF) << 8) | (stripped[5] & 0xFF));
            }
            ByteArrayOutputStream withExif = new ByteArrayOutputStream(stripped.length + app1.length);
            withExif.write(stripped, 0, at);
            withExif.write(app1, 0, app1.length);
            withExif.write(stripped, at, stripped.length - at);
            stripped = withExif.toByteArray();
        }
        return new Stripped(stripped, true, orientation);
    }

    // --- PNG ----------------------------------------------------------------

    private static final Set<String> PNG_DROP = Set.of("eXIf", "tEXt", "zTXt", "iTXt", "tIME");
    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};

    private static Stripped png(byte[] in) {
        if (in.length < 8 || !Arrays.equals(Arrays.copyOf(in, 8), PNG_SIGNATURE)) {
            return new Stripped(in, false, 1);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(in.length);
        out.write(in, 0, 8);
        int orientation = 1;
        boolean changed = false;
        int i = 8;
        while (i + 12 <= in.length) {
            int length = u32be(in, i);
            String type = new String(in, i + 4, 4, StandardCharsets.ISO_8859_1);
            int end = i + 12 + length;
            if (length < 0 || end > in.length) {
                return new Stripped(in, false, 1);
            }
            if ("eXIf".equals(type)) {
                orientation = orientation(in, i + 8, i + 8 + length);
            }
            if (PNG_DROP.contains(type)) {
                changed = true;
            } else {
                if ("IDAT".equals(type) && orientation != 1 && !wroteExif(out)) {
                    writePngChunk(out, "eXIf", minimalTiff(orientation)); // 이미지 데이터 앞에 (PNG 규칙)
                }
                out.write(in, i, 12 + length);
            }
            i = end;
            if ("IEND".equals(type)) {
                break;
            }
        }
        return changed ? new Stripped(out.toByteArray(), true, orientation) : new Stripped(in, false, orientation);
    }

    private static boolean wroteExif(ByteArrayOutputStream out) {
        byte[] b = out.toByteArray();
        for (int k = 8; k + 8 <= b.length; k++) {
            if (b[k] == 'e' && b[k + 1] == 'X' && b[k + 2] == 'I' && b[k + 3] == 'f') {
                return true;
            }
        }
        return false;
    }

    private static void writePngChunk(ByteArrayOutputStream out, String type, byte[] data) {
        byte[] t = type.getBytes(StandardCharsets.ISO_8859_1);
        out.write(data.length >>> 24);
        out.write(data.length >>> 16);
        out.write(data.length >>> 8);
        out.write(data.length);
        out.write(t, 0, 4);
        out.write(data, 0, data.length);
        CRC32 crc = new CRC32();
        crc.update(t);
        crc.update(data);
        long c = crc.getValue();
        out.write((int) (c >>> 24));
        out.write((int) (c >>> 16));
        out.write((int) (c >>> 8));
        out.write((int) c);
    }

    // --- WebP ---------------------------------------------------------------

    private static Stripped webp(byte[] in) {
        if (in.length < 12 || !startsWith(in, 0, "RIFF") || !startsWith(in, 8, "WEBP")) {
            return new Stripped(in, false, 1);
        }
        ByteArrayOutputStream body = new ByteArrayOutputStream(in.length);
        int orientation = 1;
        boolean changed = false;
        int vp8xAt = -1;
        int i = 12;
        while (i + 8 <= in.length) {
            String fourcc = new String(in, i, 4, StandardCharsets.ISO_8859_1);
            int size = u32le(in, i + 4);
            int padded = size + (size & 1);
            if (size < 0 || i + 8 + size > in.length) {
                return new Stripped(in, false, 1);
            }
            if ("EXIF".equals(fourcc)) {
                int from = i + 8;
                if (startsWith(in, from, "Exif\0\0")) {
                    from += 6;
                }
                orientation = orientation(in, from, i + 8 + size);
                changed = true;
            } else if ("XMP ".equals(fourcc)) {
                changed = true;
            } else {
                if ("VP8X".equals(fourcc)) {
                    vp8xAt = body.size() + 8;
                }
                body.write(in, i, Math.min(8 + padded, in.length - i));
            }
            i += 8 + padded;
        }
        if (!changed) {
            return new Stripped(in, false, orientation);
        }
        byte[] chunks = body.toByteArray();
        if (orientation != 1 && vp8xAt >= 0) { // 방향만 든 EXIF 를 끝에 (VP8X 규칙: 메타데이터는 이미지 뒤)
            byte[] tiff = minimalTiff(orientation);
            ByteArrayOutputStream withExif = new ByteArrayOutputStream(chunks.length + tiff.length + 8);
            withExif.write(chunks, 0, chunks.length);
            withExif.write('E');
            withExif.write('X');
            withExif.write('I');
            withExif.write('F');
            writeU32le(withExif, tiff.length);
            withExif.write(tiff, 0, tiff.length);
            if ((tiff.length & 1) == 1) {
                withExif.write(0);
            }
            chunks = withExif.toByteArray();
        }
        if (vp8xAt >= 0) { // VP8X 플래그: XMP(0x04) 끔, EXIF(0x08) 는 남긴 경우만
            int flags = chunks[vp8xAt] & 0xFF;
            flags &= ~0x04;
            flags = orientation != 1 ? (flags | 0x08) : (flags & ~0x08);
            chunks[vp8xAt] = (byte) flags;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(chunks.length + 12);
        out.write('R');
        out.write('I');
        out.write('F');
        out.write('F');
        writeU32le(out, chunks.length + 4);
        out.write('W');
        out.write('E');
        out.write('B');
        out.write('P');
        out.write(chunks, 0, chunks.length);
        return new Stripped(out.toByteArray(), true, orientation);
    }

    // --- EXIF (TIFF) ----------------------------------------------------------

    /** TIFF 머리(II/MM)부터 IFD0 의 Orientation(0x0112) 값. 없거나 이상하면 1 */
    static int orientation(byte[] b, int start, int end) {
        if (start + 8 > end) {
            return 1;
        }
        boolean le = b[start] == 'I' && b[start + 1] == 'I';
        boolean be = b[start] == 'M' && b[start + 1] == 'M';
        if (!le && !be) {
            return 1;
        }
        int ifd = start + read32(b, start + 4, le);
        if (ifd + 2 > end || ifd < start) {
            return 1;
        }
        int count = read16(b, ifd, le);
        for (int k = 0; k < count; k++) {
            int e = ifd + 2 + k * 12;
            if (e + 12 > end) {
                return 1;
            }
            if (read16(b, e, le) == 0x0112) {
                int v = read16(b, e + 8, le);
                return v >= 1 && v <= 8 ? v : 1;
            }
        }
        return 1;
    }

    /** Orientation 태그 하나뿐인 TIFF (big-endian) */
    static byte[] minimalTiff(int orientation) {
        return new byte[] {
            'M', 'M', 0, 42, 0, 0, 0, 8, // 머리 · IFD0 위치
            0, 1, // 항목 1개
            0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, (byte) orientation, 0, 0, // Orientation SHORT 1개
            0, 0, 0, 0, // 다음 IFD 없음
        };
    }

    private static int read16(byte[] b, int at, boolean le) {
        return le ? (b[at] & 0xFF) | (b[at + 1] & 0xFF) << 8 : (b[at] & 0xFF) << 8 | (b[at + 1] & 0xFF);
    }

    private static int read32(byte[] b, int at, boolean le) {
        return le ? (b[at] & 0xFF) | (b[at + 1] & 0xFF) << 8 | (b[at + 2] & 0xFF) << 16 | (b[at + 3] & 0xFF) << 24
                : (b[at] & 0xFF) << 24 | (b[at + 1] & 0xFF) << 16 | (b[at + 2] & 0xFF) << 8 | (b[at + 3] & 0xFF);
    }

    private static int u32be(byte[] b, int at) {
        return read32(b, at, false);
    }

    private static int u32le(byte[] b, int at) {
        return read32(b, at, true);
    }

    private static void writeU32le(ByteArrayOutputStream out, int v) {
        out.write(v);
        out.write(v >>> 8);
        out.write(v >>> 16);
        out.write(v >>> 24);
    }

    private static boolean startsWith(byte[] b, int at, String s) {
        if (at + s.length() > b.length) {
            return false;
        }
        for (int k = 0; k < s.length(); k++) {
            if (b[at + k] != (byte) s.charAt(k)) {
                return false;
            }
        }
        return true;
    }
}
