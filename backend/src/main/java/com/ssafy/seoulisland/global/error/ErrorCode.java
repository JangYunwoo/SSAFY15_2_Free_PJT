package com.ssafy.seoulisland.global.error;

import org.springframework.http.HttpStatus;

/**
 * {@code /api/v1} · {@code /internal/v1} 공통 오류 코드.
 *
 * <p>목록과 HTTP 매핑은 {@code docs/mvp.md} §13.2 공통 오류 계약을 그대로 따른다.
 * 레거시 {@code /api} 경로는 기존 {@link ErrorResponse} 형식을 유지한다.
 */
public enum ErrorCode {

    OUTSTANDING_LOAN(HttpStatus.CONFLICT, "남은 대출을 모두 갚은 뒤 다른 주민의 차량이나 디자인을 구매할 수 있어요."),
    ACCOUNT_WITHDRAWAL_NOT_ALLOWED(HttpStatus.CONFLICT, "이 계정은 일반 탈퇴를 사용할 수 없어요."),
    INVALID_CONFIRMATION(HttpStatus.BAD_REQUEST, "확인란에 DELETE를 입력해 주세요."),
    INVALID_CURRENT_PASSWORD(HttpStatus.BAD_REQUEST, "지금 비밀번호가 올바르지 않아요."),

    /* 400 — 형식·범위·입력 방향·파일 오류 */
    INVALID_REQUEST(HttpStatus.BAD_REQUEST, "요청 값이 올바르지 않습니다."),
    INVALID_VIEW_SET(HttpStatus.BAD_REQUEST, "FRONT 사진 1장이 필요하고 같은 방향을 두 번 넣을 수 없습니다."),
    UNSUPPORTED_FILE(HttpStatus.BAD_REQUEST, "지원하지 않는 파일입니다."),
    /** 차 외형 값이 v1 규칙에 맞지 않는다. details.field 에 어느 값인지 담는다. (차량 색상 MVP) */
    INVALID_APPEARANCE(HttpStatus.BAD_REQUEST, "외형 값이 올바르지 않습니다."),
    /** 모르는 외형 schemaVersion. (차량 색상 MVP) */
    UNSUPPORTED_APPEARANCE_SCHEMA(HttpStatus.BAD_REQUEST, "지원하지 않는 외형 형식입니다."),
    /** Customization v1 schema·크기·stock allowlist·source 전이 위반. details: path, reason (차량 꾸미기) */
    INVALID_CUSTOMIZATION(HttpStatus.BAD_REQUEST, "꾸미기 데이터가 올바르지 않습니다."),
    /** decal·cache 파일의 MIME·실제 포맷·해상도·checksum 불일치 (차량 꾸미기) */
    UNSUPPORTED_IMAGE(HttpStatus.BAD_REQUEST, "쓸 수 없는 이미지입니다."),

    /* 401 — 인증 없음·만료 */
    AUTH_REQUIRED(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."),

    /* 403 — 소유권·권한 없음 */
    NOT_OWNER(HttpStatus.FORBIDDEN, "권한이 없습니다."),
    /** 운영 정책 위반으로 이용이 정지된 계정 (관리자 제재 GAME_BAN). details: endsAt(없으면 영구) · reason */
    ACCOUNT_BANNED(HttpStatus.FORBIDDEN, "이용이 제한된 계정이에요."),
    /** AI 자동차 2단계 베타 모드(GAME_DESIGN · REALISTIC_PHOTO)는 베타 대상만 고를 수 있다. details: mode */
    GENERATION_MODE_NOT_ALLOWED(HttpStatus.FORBIDDEN, "아직 쓸 수 없는 생성 모드예요."),

    /* 404 — 대상 없음 또는 타인 리소스 숨김 */
    RESOURCE_NOT_FOUND(HttpStatus.NOT_FOUND, "대상을 찾을 수 없습니다."),
    /** 내 차가 아니거나(타인 차 숨김) 자동차가 아니거나 인스턴스가 없다. (차량 색상 MVP) */
    VEHICLE_NOT_FOUND(HttpStatus.NOT_FOUND, "자동차를 찾을 수 없습니다."),
    /** 업로드 파일이 없음·남의 것·finalize(CLEAN) 전. 존재 여부를 드러내지 않으려 404 (차량 꾸미기) */
    FILE_NOT_OWNED(HttpStatus.NOT_FOUND, "파일을 찾을 수 없습니다."),

    /* 405 — 주소는 있지만 그 요청 방식(GET · POST ...)은 없음. 예전에는 500 으로 나갔다 */
    METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED, "지원하지 않는 요청 방식입니다."),

    /* 409 — 현재 상태 충돌 */
    ALREADY_CLAIMED(HttpStatus.CONFLICT, "이미 처리된 요청입니다."),
    ALREADY_PURCHASED(HttpStatus.CONFLICT, "이미 저장한 결과입니다."),
    ALREADY_FINALIZED(HttpStatus.CONFLICT, "이미 업로드를 마친 파일입니다."),
    PRICE_CHANGED(HttpStatus.CONFLICT, "가격이 바뀌었습니다. 최신 정보를 다시 받아 주세요."),
    IDEMPOTENCY_KEY_REUSED(HttpStatus.CONFLICT, "같은 키로 다른 요청을 보냈습니다."),
    ASSET_BUSY(HttpStatus.CONFLICT, "다른 작업이 진행 중입니다."),
    JOB_NOT_RETRYABLE(HttpStatus.CONFLICT, "다시 시도할 수 없는 작업입니다."),
    STALE_VERSION(HttpStatus.CONFLICT, "오래된 버전입니다. 최신 상태를 다시 받아 주세요."),
    /** 캠페인 실행 확인 토큰이 없거나 · 다른 캠페인 · 다른 관리자 · 금액/인원 바뀜 · 만료. (9번 2-c) */
    CONFIRM_TOKEN_INVALID(HttpStatus.CONFLICT, "확인 정보가 맞지 않거나 만료됐어요. 미리보기를 다시 해 주세요."),
    /** worker lease 토큰·소유자 불일치 또는 만료. (문서에 없는 신규 코드 — D-22) */
    LEASE_INVALID(HttpStatus.CONFLICT, "작업 임대 정보가 올바르지 않습니다."),
    /** 지금 쓸 수 있는(ACTIVE) 차가 아니다. (차량 색상 MVP) */
    VEHICLE_NOT_ACTIVE(HttpStatus.CONFLICT, "지금 쓸 수 있는 자동차가 아닙니다."),
    /** 외형 리비전이 그사이 바뀌었다. details 에 서버의 현재 외형·리비전을 담는다. (차량 색상 MVP) */
    APPEARANCE_REVISION_CONFLICT(HttpStatus.CONFLICT, "다른 곳에서 먼저 외형을 바꿨습니다. 최신 상태를 확인해 주세요."),
    /** 이 차 모델은 검증된 도색 마스크가 없어 색을 바꿀 수 없다. (차량 색상 MVP) */
    APPEARANCE_NOT_SUPPORTED(HttpStatus.CONFLICT, "이 차 모델은 아직 차체 색 바꾸기를 지원하지 않습니다."),
    /* 차량 꾸미기 (docs/api/vehicle-customization-api.md §1.5) */
    VERSION_CONFLICT(HttpStatus.CONFLICT, "다른 곳에서 먼저 바뀌었습니다. 최신 상태를 다시 받아 주세요."),
    ACTIVE_CUSTOMIZATION(HttpStatus.CONFLICT, "장착 중인 꾸미기는 지울 수 없습니다."),
    /** 꾸미기 스티커가 차의 차종 옆면에 맞지 않음 (창 · 바퀴 · 범퍼에 가림) — details: bodyClass · decalIndex · reason */
    CHASSIS_INCOMPATIBLE(HttpStatus.CONFLICT, "이 꾸미기는 이 차종에 맞지 않습니다."),
    LAST_CUSTOMIZATION(HttpStatus.CONFLICT, "마지막 꾸미기는 지울 수 없습니다."),
    /** 등급별 보유 한도(등급마다 5대)를 넘음 — details: grade · gradeName · count · limit */
    VEHICLE_GRADE_LIMIT(HttpStatus.CONFLICT, "이 등급 탈것은 더 가질 수 없어요."),
    PRESET_LIMIT(HttpStatus.CONFLICT, "차 한 대에 꾸미기는 20개까지 저장할 수 있습니다."),
    /** 12단계 디자인 거래 */
    DESIGN_NOT_SELLABLE(HttpStatus.CONFLICT, "팔 수 없는 디자인입니다."),
    DESIGN_ALREADY_LISTED(HttpStatus.CONFLICT, "이미 팔고 있는 디자인입니다."),
    DESIGN_NOT_FOR_SALE(HttpStatus.CONFLICT, "지금은 팔지 않는 디자인입니다."),
    DESIGN_ALREADY_LICENSED(HttpStatus.CONFLICT, "이미 산 디자인입니다."),
    ANALYSIS_IN_PROGRESS(HttpStatus.CONFLICT, "진행 중인 사진 분석이 있습니다."),
    /** 사진 분석 worker 의 lease 만료·fencing token·attempt 불일치 */
    JOB_LEASE_LOST(HttpStatus.CONFLICT, "작업 임대가 끊겼습니다."),

    /* 422 — 업무 규칙 불충족 */
    ARTIFACT_NOT_READY(HttpStatus.UNPROCESSABLE_CONTENT, "검사를 통과한 결과가 아직 없습니다."),
    QUEST_NOT_READY(HttpStatus.UNPROCESSABLE_CONTENT, "조건을 아직 채우지 못했습니다."),
    INSUFFICIENT_COIN(HttpStatus.UNPROCESSABLE_CONTENT, "코인이 모자랍니다."),
    INCOMPATIBLE_TEMPLATE(HttpStatus.UNPROCESSABLE_CONTENT, "차량 템플릿과 맞지 않습니다."),
    INVALID_STATE_TRANSITION(HttpStatus.UNPROCESSABLE_CONTENT, "지금 상태에서는 할 수 없는 작업입니다."),
    SELF_PURCHASE_NOT_ALLOWED(HttpStatus.UNPROCESSABLE_CONTENT, "본인 작품은 구매할 수 없습니다."),

    /* 429 — 반복·동시 생성 제한 초과 */
    RATE_LIMITED(HttpStatus.TOO_MANY_REQUESTS, "요청이 너무 잦습니다. 잠시 뒤에 다시 해 주세요."),
    GENERATION_LIMIT_EXCEEDED(HttpStatus.TOO_MANY_REQUESTS, "생성 제한을 넘었습니다."),

    /* 500 */
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "서버에서 문제가 생겼습니다."),

    /* 503 — 우리 잘못이 아니라 의존 서비스가 지금 없는 경우 */
    /**
     * 오브젝트 스토리지에 닿지 못했다. (문서에 없는 신규 코드 — D-24)
     *
     * <p>500 과 구분하는 이유는 클라이언트의 행동이 다르기 때문이다. 500 은 "서버 결함이니
     * 같은 요청을 다시 보내도 소용없다"는 뜻이고, 503 은 "지금은 안 되지만 잠시 뒤에는 된다"는
     * 뜻이다. 스토리지가 잠깐 끊긴 것을 500 으로 알리면 사용자는 재시도를 포기한다.
     */
    STORAGE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "파일 저장소에 연결하지 못했습니다. 잠시 뒤에 다시 해 주세요."),
    /**
     * 생성 대기열이 가득 찼다. (문서에 없는 신규 코드 — 9/12 성능 안정화)
     *
     * <p>사용자 개인 한도(429 GENERATION_LIMIT_EXCEEDED)와 다르다. 이 사용자가 잘못한 것이 아니라
     * 서버 전체가 지금 받을 수 있는 양을 넘었다. 무한정 쌓아 두면 대기 시간만 길어지고
     * 사용자는 몇십 분 뒤에야 실패를 본다. 일찍 거절하고 {@code Retry-After} 로 다시 올 때를 알린다.
     */
    GENERATION_QUEUE_FULL(HttpStatus.SERVICE_UNAVAILABLE, "지금 만드는 사람이 많아요. 잠시 뒤에 다시 해 주세요."),
    GENERATION_WORKER_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "이 방식의 생성 서버가 준비되지 않았습니다."),
    /** 운영자가 기능 스위치로 잠시 막았다 (9번 2-d). details: code(스위치) · message(유저 안내 — 화면은 그대로 토스트) */
    FEATURE_DISABLED(HttpStatus.SERVICE_UNAVAILABLE, "지금은 잠시 쓸 수 없는 기능이에요.");

    private final HttpStatus status;
    private final String defaultMessage;

    ErrorCode(HttpStatus status, String defaultMessage) {
        this.status = status;
        this.defaultMessage = defaultMessage;
    }

    public HttpStatus status() {
        return status;
    }

    public String defaultMessage() {
        return defaultMessage;
    }
}
