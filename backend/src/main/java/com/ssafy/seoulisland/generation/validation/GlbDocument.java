package com.ssafy.seoulisland.generation.validation;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * GLB 컨테이너를 청크 단위로 연 결과.
 *
 * <p>glTF 라이브러리를 들이지 않고 직접 읽는다. 검사기가 보려는 것은 "정상적인 모델"이
 * 아니라 <b>악의적이거나 망가진 파일</b>이라, 관대하게 복구해 주는 파서는 오히려 방해가 된다.
 * 길이가 어긋나거나 청크가 겹치면 그 자체가 거부 사유다.
 *
 * <p>구조: 헤더 12바이트(magic·version·length) 뒤에 청크가 이어진다.
 * 각 청크는 길이 4 + 타입 4 + 내용. 첫 청크는 JSON, 두 번째가 있으면 BIN 이다.
 */
public record GlbDocument(JsonNode json, byte[] binary) {

    public static final int MAGIC = 0x46546C67;   // "glTF"
    private static final int CHUNK_JSON = 0x4E4F534A;
    private static final int CHUNK_BIN = 0x004E4942;
    private static final int HEADER_BYTES = 12;
    private static final int CHUNK_HEADER_BYTES = 8;

    /** 열지 못한 이유. 메시지가 그대로 검사 보고서에 들어간다. */
    public static final class MalformedGlbException extends RuntimeException {
        public MalformedGlbException(String message) {
            super(message);
        }
    }

    public static GlbDocument parse(byte[] bytes, ObjectMapper mapper) {
        if (bytes == null || bytes.length < HEADER_BYTES) {
            throw new MalformedGlbException("GLB 파일이 너무 짧습니다.");
        }
        ByteBuffer buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (buffer.getInt() != MAGIC) {
            throw new MalformedGlbException("GLB 형식이 아닙니다.");
        }
        int version = buffer.getInt();
        if (version != 2) {
            throw new MalformedGlbException("glTF 2.0 이 아닙니다: version=" + version);
        }
        int declaredLength = buffer.getInt();
        if (declaredLength != bytes.length) {
            throw new MalformedGlbException("GLB 머리글의 길이(%d)와 실제 크기(%d)가 다릅니다."
                    .formatted(declaredLength, bytes.length));
        }

        JsonNode json = null;
        byte[] binary = null;
        while (buffer.remaining() >= CHUNK_HEADER_BYTES) {
            int chunkLength = buffer.getInt();
            int chunkType = buffer.getInt();
            if (chunkLength < 0 || chunkLength > buffer.remaining()) {
                // 길이를 부풀려 파서를 범위 밖으로 끌고 가려는 파일을 여기서 끊는다.
                throw new MalformedGlbException("GLB 청크 길이가 파일 범위를 벗어납니다.");
            }
            byte[] chunk = new byte[chunkLength];
            buffer.get(chunk);
            if (chunkType == CHUNK_JSON && json == null) {
                json = readJson(chunk, mapper);
            } else if (chunkType == CHUNK_BIN && binary == null) {
                binary = chunk;
            }
        }
        if (json == null) {
            throw new MalformedGlbException("GLB 에 JSON 청크가 없습니다.");
        }
        return new GlbDocument(json, binary);
    }

    private static JsonNode readJson(byte[] chunk, ObjectMapper mapper) {
        try {
            return mapper.readTree(new String(chunk, StandardCharsets.UTF_8));
        } catch (RuntimeException e) {
            throw new MalformedGlbException("GLB 의 JSON 청크를 읽을 수 없습니다.");
        }
    }

    /** bufferView 가 가리키는 바이트. 범위를 벗어나면 빈 값. */
    public Optional<byte[]> view(int bufferViewIndex) {
        JsonNode views = json.path("bufferViews");
        if (binary == null || !views.isArray() || bufferViewIndex < 0 || bufferViewIndex >= views.size()) {
            return Optional.empty();
        }
        JsonNode view = views.get(bufferViewIndex);
        int offset = view.path("byteOffset").asInt(0);
        int length = view.path("byteLength").asInt(0);
        if (offset < 0 || length <= 0 || offset + length > binary.length) {
            return Optional.empty();
        }
        byte[] slice = new byte[length];
        System.arraycopy(binary, offset, slice, 0, length);
        return Optional.of(slice);
    }

    public int count(String arrayName) {
        JsonNode node = json.path(arrayName);
        return node.isArray() ? node.size() : 0;
    }
}
