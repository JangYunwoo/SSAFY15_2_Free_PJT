package com.ssafy.seoulisland.identity.auth;

import java.io.Serializable;
import java.util.UUID;

import org.springframework.security.core.AuthenticatedPrincipal;

/**
 * 로그인한 사용자의 최소 신원. 세션 {@code SecurityContext} 의 principal 로 들어간다.
 *
 * <p>행위자 id 는 오직 이 값에서만 나온다. {@code /api/v1} 요청 본문은 {@code playerId} 를
 * 싣지 않고, 컨트롤러는 {@link CurrentPlayer} 로만 행위자를 받는다 (docs/mvp.md §13).
 *
 * <p>Spring Session JDBC 가 세션 속성을 직렬화해서 {@code spring_session_attributes} 에
 * 저장하므로 {@link Serializable} 이어야 한다. 비밀번호 해시·이메일 같은 값은 담지 않는다.
 * 코인 잔액·권한처럼 바뀌는 값도 담지 않고 필요할 때 DB 에서 다시 읽는다.
 *
 * <p>{@link AuthenticatedPrincipal} 을 구현해 {@code Authentication.getName()} 이
 * 레코드 {@code toString()} 대신 playerId 만 돌려주게 한다. 이 값이 Spring Session 의
 * {@code spring_session.principal_name VARCHAR(100)} 에 들어가므로, 구현하지 않으면
 * 로그인할 때 "value too long" 으로 실패한다 (ERROR_LOG ERR-20261019-006).
 * 닉네임은 사용자가 바꿀 수 있어 식별자로 쓰지 않는다.
 */
public record PlayerPrincipal(UUID accountId, UUID playerId, String nickname)
        implements AuthenticatedPrincipal, Serializable {

    private static final long serialVersionUID = 1L;

    @Override
    public String getName() {
        return playerId.toString();
    }
}
