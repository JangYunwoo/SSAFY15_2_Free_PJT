package com.ssafy.seoulisland.generation.worker;

import org.springframework.boot.diagnostics.AbstractFailureAnalyzer;
import org.springframework.boot.diagnostics.FailureAnalysis;

/** 로컬 GPU Worker 준비 실패를 스택 트레이스 대신 "무엇이 문제 / 어떻게 고치나" 로 보여 준다. */
public class LocalWorkerFailureAnalyzer extends AbstractFailureAnalyzer<LocalWorkerStartupException> {

    @Override
    protected FailureAnalysis analyze(Throwable rootFailure, LocalWorkerStartupException cause) {
        return new FailureAnalysis(cause.description(), cause.action(), cause);
    }
}
