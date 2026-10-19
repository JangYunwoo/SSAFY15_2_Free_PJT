package com.ssafy.seoulisland.generation.validation;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/**
 * 검사기 테스트용 GLB 를 손으로 만든다.
 *
 * <p>검사기가 상대하는 것은 정상 파일이 아니라 <b>망가지거나 악의적인 파일</b>이다.
 * 정상 내보내기 도구로는 그런 파일을 만들 수 없어서 바이트를 직접 조립한다.
 */
public final class GlbFixtures {

    private static final int MAGIC = 0x46546C67;
    private static final int CHUNK_JSON = 0x4E4F534A;
    private static final int CHUNK_BIN = 0x004E4942;

    private GlbFixtures() {
    }

    /**
     * 검사를 통과하도록 만든 기준 GLB.
     *
     * @param minY   바닥 위치 (0 이면 접지)
     * @param length Z 축 길이 (미터)
     */
    public static byte[] car(double minY, double length, double width, double height) {
        String json = """
                {"asset":{"version":"2.0"},
                 "scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
                 "materials":[{"name":"body"}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":8,
                               "min":[%s,%s,%s],"max":[%s,%s,%s]}]}
                """.formatted(
                num(-width / 2), num(minY), num(-length / 2),
                num(width / 2), num(minY + height), num(length / 2));
        return glb(json, null);
    }

    /** 기본값: 바닥 접지, 4.3m x 1.8m x 1.45m */
    public static byte[] car() {
        return car(0.0, 4.3, 1.8, 1.45);
    }

    /** 임의 JSON 으로 만든 GLB */
    public static byte[] withJson(String json) {
        return glb(json, null);
    }

    /** JSON + BIN 청크 */
    public static byte[] withBinary(String json, byte[] binary) {
        return glb(json, binary);
    }

    /** 머리글의 전체 길이만 거짓으로 적은 GLB */
    public static byte[] lyingLength(int declaredLength) {
        byte[] valid = car();
        ByteBuffer buffer = ByteBuffer.wrap(valid).order(ByteOrder.LITTLE_ENDIAN);
        buffer.putInt(8, declaredLength);
        return valid;
    }

    private static byte[] glb(String json, byte[] binary) {
        byte[] jsonBytes = pad(json.getBytes(StandardCharsets.UTF_8), (byte) 0x20);
        byte[] binBytes = binary == null ? null : pad(binary, (byte) 0x00);

        int total = 12 + 8 + jsonBytes.length + (binBytes == null ? 0 : 8 + binBytes.length);
        ByteBuffer buffer = ByteBuffer.allocate(total).order(ByteOrder.LITTLE_ENDIAN);
        buffer.putInt(MAGIC);
        buffer.putInt(2);
        buffer.putInt(total);
        buffer.putInt(jsonBytes.length);
        buffer.putInt(CHUNK_JSON);
        buffer.put(jsonBytes);
        if (binBytes != null) {
            buffer.putInt(binBytes.length);
            buffer.putInt(CHUNK_BIN);
            buffer.put(binBytes);
        }
        return buffer.array();
    }

    private static byte[] pad(byte[] bytes, byte filler) {
        int padding = (4 - (bytes.length % 4)) % 4;
        if (padding == 0) {
            return bytes;
        }
        byte[] padded = new byte[bytes.length + padding];
        System.arraycopy(bytes, 0, padded, 0, bytes.length);
        for (int i = bytes.length; i < padded.length; i++) {
            padded[i] = filler;
        }
        return padded;
    }

    private static String num(double value) {
        return String.valueOf(Math.round(value * 10000.0) / 10000.0);
    }
}
