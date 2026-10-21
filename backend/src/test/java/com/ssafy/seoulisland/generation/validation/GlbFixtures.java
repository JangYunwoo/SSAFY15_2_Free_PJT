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

    /** 도색 마스크 계약(v3 · _SI_PAINT_0)을 선언한 기준 GLB. 위 4 정점이 차체(1), 아래 4 정점이 원래 색(0) */
    public static byte[] paintedCar() {
        return paintedCar("vertex-weight-v1", "SCALAR", 8, 1f, 1f, 1f, 1f, 0f, 0f, 0f, 0f);
    }

    /**
     * 도색 마스크를 선언한 GLB (망가진 마스크도 만든다).
     *
     * @param kind    선언할 primaryPaint.kind
     * @param type    _SI_PAINT_0 접근자 type
     * @param count   _SI_PAINT_0 접근자 count (POSITION 은 8)
     * @param weights BIN 에 들어갈 값
     */
    public static byte[] paintedCar(String kind, String type, int count, float... weights) {
        ByteBuffer bin = ByteBuffer.allocate(weights.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        for (float weight : weights) {
            bin.putFloat(weight);
        }
        String json = """
                {"asset":{"version":"2.0"},
                 "scene":0,"scenes":[{"nodes":[0],"extras":{"seoulislandVehicle":{
                    "contract":"seoulisland-vehicle-v3","wheels":"embedded",
                    "appearance":{"version":1,"primaryPaint":{"kind":"%s","attribute":"_SI_PAINT_0"}}}}}],
                 "nodes":[{"mesh":0}],
                 "meshes":[{"primitives":[{"attributes":{"POSITION":0,"_SI_PAINT_0":1}}]}],
                 "materials":[{"name":"body"}],
                 "buffers":[{"byteLength":%d}],
                 "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":%d}],
                 "accessors":[{"type":"VEC3","componentType":5126,"count":8,
                               "min":[-0.9,0.0,-2.15],"max":[0.9,1.45,2.15]},
                              {"type":"%s","componentType":5126,"count":%d,"bufferView":0}]}
                """.formatted(kind, weights.length * 4, weights.length * 4, type, count);
        return glb(json, bin.array());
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
