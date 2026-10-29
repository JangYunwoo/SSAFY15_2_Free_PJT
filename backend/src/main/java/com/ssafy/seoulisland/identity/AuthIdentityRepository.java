package com.ssafy.seoulisland.identity;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AuthIdentityRepository extends JpaRepository<AuthIdentity, UUID> {

    /** 로그인 조회. {@code uq_auth_identity_provider_subject} 로 최대 1건이다. */
    Optional<AuthIdentity> findByProviderAndProviderSubject(AuthProvider provider, String providerSubject);

    /** 회원가입 시 중복 ID 선검사. */
    boolean existsByProviderAndProviderSubject(AuthProvider provider, String providerSubject);

    /** 마이페이지 비밀번호 재설정: 이 계정의 아이디 · 비밀번호 로그인 수단 */
    Optional<AuthIdentity> findFirstByAccountIdAndProvider(UUID accountId, AuthProvider provider);
}
