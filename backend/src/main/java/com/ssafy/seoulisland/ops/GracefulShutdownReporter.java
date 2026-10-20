package com.ssafy.seoulisland.ops;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.context.ApplicationContext;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 정상 종료 시작을 알린다.
 *
 * <p>종료 순서 (application.yml 의 {@code server.shutdown=graceful} 과 함께 동작한다)
 * <ol>
 *   <li>여기서 readiness 를 {@code REFUSING_TRAFFIC} 으로 바꾼다. 로드밸런서가
 *       {@code /actuator/health/readiness} 503 을 보고 새 요청을 보내지 않는다.</li>
 *   <li>웹 서버가 새 연결을 받지 않고, 처리 중인 요청은
 *       {@code spring.lifecycle.timeout-per-shutdown-phase} 까지 끝나기를 기다린다.</li>
 *   <li>스케줄러(회수·정리·감시)는 진행 중인 실행이 끝날 때까지 기다린다
 *       ({@code spring.task.scheduling.shutdown.await-termination}).</li>
 *   <li>worker 가 들고 있던 임대는 그대로 DB 에 남는다. 재기동 뒤 worker 의 heartbeat 가 이어지면
 *       그대로 진행되고, 끊겼으면 임대 만료 후 회수 스케줄러가 대기열로 되돌린다. 작업은 잃지 않는다.</li>
 * </ol>
 */
@Component
public class GracefulShutdownReporter {

    private static final Logger log = LoggerFactory.getLogger("ops.shutdown");

    private final InFlightRequests inFlight;

    public GracefulShutdownReporter(InFlightRequests inFlight) {
        this.inFlight = inFlight;
    }

    @EventListener
    public void onClose(ContextClosedEvent event) {
        ApplicationContext context = event.getApplicationContext();
        if (context.getParent() != null) {
            return;
        }
        AvailabilityChangeEvent.publish(context, ReadinessState.REFUSING_TRAFFIC);
        log.info("event=shutdown_started inFlightRequests={} (처리 중인 요청을 마친 뒤 종료합니다)",
                inFlight.active());
    }
}
