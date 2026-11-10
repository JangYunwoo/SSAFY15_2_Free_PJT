package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;

/**
 * 관리자 쓰기 핸들러는 모두 {@link AdminWrite} 가 있어야 한다 (9번 2-b, 스프링 컨텍스트 없이 매핑 애너테이션만 읽음).
 * 새 관리자 POST · PUT · PATCH · DELETE 를 만들고 {@code @AdminWrite} 를 빼먹으면 여기서 실패한다.
 */
class AdminWriteAnnotationTest {

    private static final Set<RequestMethod> WRITES = EnumSet.of(RequestMethod.POST, RequestMethod.PUT,
            RequestMethod.PATCH, RequestMethod.DELETE);

    /** 상태를 안 바꿔서 감사 기록이 없는 POST ({@code audited = false}). 이 밖에 더하면 실패한다. */
    static final Set<String> NOT_AUDITED = Set.of(
            "POST /api/v1/admin/reward-campaigns/{id}/preview",
            "POST /api/v1/admin/npc/voice-preview",
            "POST /api/v1/admin/npc/voices/{code}/candidates");

    record Handler(String key, Method method) {}

    static List<Handler> adminHandlers() throws ClassNotFoundException {
        ClassPathScanningCandidateComponentProvider scan = new ClassPathScanningCandidateComponentProvider(false);
        scan.addIncludeFilter(new AnnotationTypeFilter(Controller.class));
        List<Handler> out = new ArrayList<>();
        for (BeanDefinition bd : scan.findCandidateComponents("com.ssafy.seoulisland")) {
            Class<?> type = Class.forName(bd.getBeanClassName());
            RequestMapping classMapping = AnnotatedElementUtils.findMergedAnnotation(type, RequestMapping.class);
            String[] prefixes = classMapping == null || classMapping.path().length == 0 ? new String[] {""} : classMapping.path();
            for (Method m : type.getDeclaredMethods()) {
                RequestMapping rm = AnnotatedElementUtils.findMergedAnnotation(m, RequestMapping.class);
                if (rm == null) {
                    continue;
                }
                String[] paths = rm.path().length == 0 ? new String[] {""} : rm.path();
                Set<RequestMethod> verbs = rm.method().length == 0 ? EnumSet.allOf(RequestMethod.class) : EnumSet.of(rm.method()[0], rm.method());
                for (String prefix : prefixes) {
                    for (String path : paths) {
                        String full = prefix + path;
                        if (!AdminPathInterceptor.covers(full)) {
                            continue;
                        }
                        for (RequestMethod verb : verbs) {
                            out.add(new Handler(verb + " " + full, m));
                        }
                    }
                }
            }
        }
        return out;
    }

    @Test
    @DisplayName("관리자 POST · PUT · PATCH · DELETE 핸들러는 모두 @AdminWrite 가 있다 (/admin/auth/** 제외)")
    void 쓰기는_모두_AdminWrite() throws Exception {
        List<Handler> all = adminHandlers();
        Map<String, String> missing = new TreeMap<>();
        Set<String> writes = new TreeSet<>();
        for (Handler h : all) {
            RequestMethod verb = RequestMethod.valueOf(h.key().substring(0, h.key().indexOf(' ')));
            if (!WRITES.contains(verb)) {
                continue;
            }
            writes.add(h.key());
            if (h.method().getAnnotation(AdminWrite.class) == null) {
                missing.put(h.key(), h.method().getDeclaringClass().getSimpleName() + "#" + h.method().getName());
            }
        }
        // 매핑 수집이 깨져 0개로 "통과" 하는 것을 막는다
        assertThat(writes).as("관리자 쓰기 핸들러 수").hasSizeGreaterThan(60);
        assertThat(missing).as("@AdminWrite 없는 관리자 쓰기 핸들러").isEmpty();
    }

    @Test
    @DisplayName("audited = false (누락 검사 끔) 는 미리보기 2개뿐 · 코드는 감사 action 형식")
    void 검사_끔은_목록만() throws Exception {
        Set<String> off = new TreeSet<>();
        for (Handler h : adminHandlers()) {
            AdminWrite w = h.method().getAnnotation(AdminWrite.class);
            if (w == null) {
                continue;
            }
            assertThat(w.value()).as(h.key()).matches("^[A-Z][A-Z0-9_]{1,39}$");
            if (!w.audited()) {
                off.add(h.key());
            }
        }
        assertThat(off).isEqualTo(new TreeSet<>(NOT_AUDITED));
    }

    @Test
    @DisplayName("관리자 경로 밖에는 @AdminWrite 를 붙이지 않는다")
    void 관리자_밖에는_없음() throws Exception {
        Set<Method> admin = new java.util.HashSet<>();
        for (Handler h : adminHandlers()) {
            admin.add(h.method());
        }
        ClassPathScanningCandidateComponentProvider scan = new ClassPathScanningCandidateComponentProvider(false);
        scan.addIncludeFilter(new AnnotationTypeFilter(Controller.class));
        List<String> stray = new ArrayList<>();
        for (BeanDefinition bd : scan.findCandidateComponents("com.ssafy.seoulisland")) {
            for (Method m : Class.forName(bd.getBeanClassName()).getDeclaredMethods()) {
                if (m.getAnnotation(AdminWrite.class) != null && !admin.contains(m)) {
                    stray.add(m.getDeclaringClass().getSimpleName() + "#" + m.getName());
                }
            }
        }
        assertThat(stray).isEmpty();
    }
}
