package com.ssafy.seoulisland.storage;

/**
 * 스토리지에 실제로 올라가 있는 오브젝트의 사실 정보.
 *
 * <p>클라이언트가 보낸 메타데이터가 아니라 스토리지가 돌려준 값이다.
 * 업로드 검증(크기·타입)은 반드시 이 값으로 한다.
 */
public record StoredObject(String storageKey, long sizeBytes, String contentType, String etag) {
}
