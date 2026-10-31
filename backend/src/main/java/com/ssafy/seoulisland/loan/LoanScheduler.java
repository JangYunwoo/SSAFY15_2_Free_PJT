package com.ssafy.seoulisland.loan;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 압류 시각(기한 + 유예)이 지나도록 다 못 갚은 대출의 담보 집을 압류한다. 서버가 꺼져 있던 동안 지난 것도 켜지면 처리한다.
 * 같은 확인에서 갚는 중인 대출에 상환 안내 메일(D7 · D12 · 연체)도 보낸다 ({@link LoanService#remindDue}). */
@Component
public class LoanScheduler {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }
    private static final Logger log = LoggerFactory.getLogger(LoanScheduler.class);

    private final LoanService loans;

    public LoanScheduler(LoanService loans) { this.loans = loans; }

    @Scheduled(fixedDelayString = "${app.loan.check-ms:30000}", initialDelayString = "${app.loan.check-ms:30000}")
    public void run() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "loan", this::runNow);
    }

    void runNow() {
        try {
            for (var f : loans.forecloseDue())
                log.info("대출 압류: 플레이어 {} 의 {} (대출 {}건)", f.player(), f.propertyName(), f.loans().size());
        } catch (RuntimeException e) {
            log.warn("대출 압류 확인 실패 (다음 확인 때 다시 시도): {}", e.getMessage(), e);
        }
        // 상환 안내 메일 (D7 · D12 · 연체). 대출 · 단계마다 dedupe_key 로 한 번만이라 재시작 · 여러 서버에도 안전
        try {
            for (var r : loans.remindDue())
                log.info("대출 상환 안내: 플레이어 {} 대출 {} 단계 {} (갚을 돈 {}냥)", r.player(), r.loan(), r.stage(), r.owed());
        } catch (RuntimeException e) {
            log.warn("대출 상환 안내 실패 (다음 확인 때 다시 시도): {}", e.getMessage(), e);
        }
    }
}
