package com.ssafy.seoulisland.mvp;

import java.util.Map;

public class ApiProblem extends RuntimeException {
    final int status;
    final String code;
    final Map<String, Object> details;

    public int status() { return status; }
    public String code() { return code; }
    public Map<String, Object> details() { return details; }

    public ApiProblem(int status, String code, String message) {
        this(status, code, message, Map.of());
    }

    public ApiProblem(int status, String code, String message, Map<String, Object> details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
