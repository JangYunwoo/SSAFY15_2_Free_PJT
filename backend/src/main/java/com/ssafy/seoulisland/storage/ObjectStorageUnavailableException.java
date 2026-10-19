package com.ssafy.seoulisland.storage;

/**
 * 오브젝트 스토리지에 지금 닿지 못한다.
 *
 * <p>"파일이 없다"와는 다르다. 파일이 없는 것은 우리 쪽 상태 문제라 410/422 로 설명하지만,
 * 이것은 의존 서비스가 잠깐 없는 것이라 재시도하면 된다. 이 구분이 응답 코드로 드러나야
 * 클라이언트가 재시도할지 포기할지 정할 수 있다 (ERROR_LOG ERR-20261019-017).
 */
public class ObjectStorageUnavailableException extends RuntimeException {

    public ObjectStorageUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
