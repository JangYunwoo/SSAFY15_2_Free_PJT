package com.ssafy.seoulisland.generation.worker;

import java.util.List;
import java.util.stream.Collectors;

/**
 * local 프로필에서 AI Worker(로컬 GPU)를 준비하지 못해 서버 기동을 멈출 때 던진다.
 *
 * <p>{@link LocalWorkerFailureAnalyzer} 가 스택 트레이스 대신 {@link #description()} 과 {@link #action()} 을
 * 보여 준다. 메시지에는 비밀값을 넣지 않는다.
 */
public class LocalWorkerStartupException extends IllegalStateException {

    /** 무엇이 잘못됐는지(what) 와 정확히 어떻게 고치는지(fix). */
    public record Problem(String what, String fix) {
    }

    private final String description;
    private final String action;

    public LocalWorkerStartupException(List<Problem> problems) {
        this(describe(problems), fixes(problems));
    }

    public LocalWorkerStartupException(String description, String action) {
        super(description + System.lineSeparator() + System.lineSeparator() + action);
        this.description = description;
        this.action = action;
    }

    public String description() {
        return description;
    }

    public String action() {
        return action;
    }

    private static final String HEADER = "로컬 서버를 시작할 수 없습니다: AI Worker(이 PC 의 NVIDIA GPU)가 준비되지 않았습니다.\n"
            + "알파테스트에서는 차량 3D 생성을 반드시 이 PC 의 GPU 에서 실행하므로, 아래 문제를 고칠 때까지 서버를 켜지 않습니다.";

    private static String describe(List<Problem> problems) {
        StringBuilder text = new StringBuilder(HEADER).append('\n');
        for (int i = 0; i < problems.size(); i++) {
            text.append("\n  [").append(i + 1).append("] ").append(problems.get(i).what());
        }
        return text.toString();
    }

    private static String fixes(List<Problem> problems) {
        StringBuilder text = new StringBuilder("해결 방법:");
        for (int i = 0; i < problems.size(); i++) {
            String fix = problems.get(i).fix().lines().collect(Collectors.joining("\n      "));
            text.append("\n  [").append(i + 1).append("] ").append(fix);
        }
        return text.append("\n\n준비 순서 전체: README.md 의 \"AI Worker (로컬 GPU 필수)\" 와 ai-worker/README.md").toString();
    }
}
