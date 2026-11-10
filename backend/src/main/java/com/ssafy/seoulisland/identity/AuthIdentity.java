package com.ssafy.seoulisland.identity;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * 계정에 연결된 인증 수단. LOCAL 은 비밀번호 해시를, OAuth 는 provider subject 를 갖는다.
 *
 * <p>테이블 {@code auth_identities} (V1__foundation.sql). 비밀번호 원문은 저장하지 않는다.
 */
@Entity
@Table(name = "auth_identities")
@org.hibernate.annotations.DynamicUpdate
public class AuthIdentity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "account_id", nullable = false)
    private Account account;

    @Enumerated(EnumType.STRING)
    @Column(name = "provider", nullable = false, length = 20)
    private AuthProvider provider;

    /** LOCAL 로그인 ID 또는 OAuth sub. */
    @Column(name = "provider_subject", nullable = false, length = 255)
    private String providerSubject;

    /** LOCAL 일 때만 채워진다. 절대 로그·응답에 노출하지 않는다. */
    @Column(name = "password_hash", length = 255)
    private String passwordHash;

    @Column(name = "last_login_at")
    private Instant lastLoginAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected AuthIdentity() {
    }

    public AuthIdentity(Account account, AuthProvider provider, String providerSubject, String passwordHash) {
        this.account = account;
        this.provider = provider;
        this.providerSubject = providerSubject;
        this.passwordHash = passwordHash;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** 로그인 성공 시각을 기록한다. */
    public void markLoggedIn(Instant at) {
        this.lastLoginAt = at;
    }

    /** 비밀번호 변경 (해시만 받는다). */
    public void changePasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    public UUID getId() {
        return id;
    }

    public Account getAccount() {
        return account;
    }

    public AuthProvider getProvider() {
        return provider;
    }

    public String getProviderSubject() {
        return providerSubject;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public Instant getLastLoginAt() {
        return lastLoginAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
