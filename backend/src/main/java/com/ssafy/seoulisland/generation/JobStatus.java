package com.ssafy.seoulisland.generation;

/**
 * 생성 작업의 상태.
 *
 * <p>{@code ck_generation_job_status} CHECK 값과 1:1 로 맞춘다.
 *
 * <p>진행 상태 6개는 QUEUED &lt; PREPROCESSING &lt; GENERATING &lt; STYLING &lt; OPTIMIZING
 * &lt; VALIDATING 순서로만 앞으로 간다. 종료 상태 4개는 순서가 없고 되돌아갈 수 없다
 * ({@link GenerationJob#requeue(java.time.Instant)} 로 다시 QUEUED 가 될 때만 예외).
 */
public enum JobStatus {

    /** 대기열. worker 가 FOR UPDATE SKIP LOCKED 로 집어간다. */
    QUEUED(0),

    /** 입력 이미지 전처리 */
    PREPROCESSING(1),

    /** 모델 추론 */
    GENERATING(2),

    /** 스타일 프로필 적용 */
    STYLING(3),

    /** 폴리곤 · 텍스처 최적화 */
    OPTIMIZING(4),

    /** 결과물 검증 */
    VALIDATING(5),

    /**
     * 성공 종료.
     *
     * <p>종료 상태의 순번은 {@code TERMINAL}(-1) 이다. enum 상수 인자에서는 뒤에 선언된 상수를
     * 참조할 수 없어(illegal forward reference) 리터럴로 적는다.
     */
    SUCCEEDED(-1),

    /** 실패 종료. error_code 에 사유를 남긴다. */
    FAILED(-1),

    /** lease · heartbeat 만료로 회수된 종료 */
    TIMEOUT(-1),

    /** 사용자 또는 운영자가 취소한 종료 */
    CANCELLED(-1);

    /** 종료 상태임을 나타내는 파이프라인 순번 */
    private static final int TERMINAL = -1;

    private final int pipelineOrder;

    JobStatus(int pipelineOrder) {
        this.pipelineOrder = pipelineOrder;
    }

    /** 아직 진행 중인가 (QUEUED ~ VALIDATING) */
    public boolean isActive() {
        return pipelineOrder != TERMINAL;
    }

    /** 더 이상 바뀌지 않는 종료 상태인가 (SUCCEEDED · FAILED · TIMEOUT · CANCELLED) */
    public boolean isTerminal() {
        return pipelineOrder == TERMINAL;
    }

    /**
     * 파이프라인 순번. 종료 상태는 {@code -1} 이다.
     *
     * <p>진행 상태끼리만 대소 비교에 의미가 있다.
     */
    public int pipelineOrder() {
        return pipelineOrder;
    }
}
