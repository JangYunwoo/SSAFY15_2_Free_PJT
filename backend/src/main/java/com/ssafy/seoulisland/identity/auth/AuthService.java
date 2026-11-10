package com.ssafy.seoulisland.identity.auth;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;

import com.ssafy.seoulisland.economy.CoinTransactionRepository;
import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.identity.Account;
import com.ssafy.seoulisland.identity.AccountRepository;
import com.ssafy.seoulisland.identity.AccountRole;
import com.ssafy.seoulisland.identity.AccountStatus;
import com.ssafy.seoulisland.identity.AuthIdentity;
import com.ssafy.seoulisland.identity.AuthIdentityRepository;
import com.ssafy.seoulisland.identity.AuthProvider;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.identity.auth.AuthDtos.AccountSummary;
import com.ssafy.seoulisland.identity.auth.AuthDtos.MeResponse;
import com.ssafy.seoulisland.identity.auth.AuthDtos.PlayerSummary;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.story.MainStoryService;

/**
 * 로컬(아이디·비밀번호) 회원가입과 로그인.
 *
 * <p>계정({@code accounts}) · 인증 수단({@code auth_identities}) · 플레이어({@code players}) 를
 * 한 트랜잭션에서 같이 만든다 (docs/erd-api-design.md §8.1).
 *
 * <p>비밀번호 원문은 {@link PasswordEncoder#encode} 로 넘기는 것 말고는 어디에도 두지 않는다.
 * 저장·로그·예외 메시지·{@code details} 어디에도 원문과 해시를 싣지 않는다.
 */
@Service
@Transactional
public class AuthService {

    private final org.springframework.jdbc.core.simple.JdbcClient db;
    private final AccountRepository accounts;
    private final AuthIdentityRepository identities;
    private final GamePlayerRepository players;
    private final PasswordEncoder passwordEncoder;
    private final MainStoryService mainStory;
    private final CoinTransactionRepository coinTransactions;
    private final ApplicationEventPublisher events;
    private final BusinessOperations operations;
    private final CoinLedger ledger;

    public static final long NICKNAME_CHANGE_COST = 10_000L;
    private static final String PENDING_NICKNAME_PREFIX = "pending_";

    static boolean isPendingNickname(String nickname) {
        return nickname != null && nickname.length() == 20 && nickname.startsWith(PENDING_NICKNAME_PREFIX);
    }

    /** 회원 닉네임이 바뀜 (커밋 뒤 섬이 이름표 · 채팅 이름을 바꿔 모두에게 알린다: IslandNicknameRelay) */
    public record NicknameChanged(UUID playerId, String nickname) {}

    /**
     * 없는 아이디로 들어온 로그인도 같은 시간만큼 해시를 계산하게 만드는 미끼 해시.
     * 응답 시간 차이로 "이 아이디는 있다" 를 알아내지 못하게 한다.
     */
    private final String decoyHash;
    /** 이용 정지 확인 (관리자 제재). 없으면 확인하지 않음 */
    private final org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.identity.LoginRestriction> restrictions;

    public AuthService(AccountRepository accounts, AuthIdentityRepository identities,
            GamePlayerRepository players, PasswordEncoder passwordEncoder, org.springframework.jdbc.core.simple.JdbcClient db,
            MainStoryService mainStory,
            CoinTransactionRepository coinTransactions,
            ApplicationEventPublisher events,
            org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.identity.LoginRestriction> restrictions,
            BusinessOperations operations, CoinLedger ledger) {
        this.operations = operations;
        this.ledger = ledger;
        this.restrictions = restrictions;
        this.db=db;
        this.accounts = accounts;
        this.identities = identities;
        this.players = players;
        this.passwordEncoder = passwordEncoder;
        this.mainStory = mainStory;
        this.coinTransactions = coinTransactions;
        this.events = events;
        this.decoyHash = passwordEncoder.encode(UUID.randomUUID().toString());
    }

    /**
     * 회원가입. 닉네임을 생략하면 주민 만들기 전까지 사용할 내부 이름을 발급한다.
     *
     * <p>먼저 중복을 조회해서 친절한 메시지를 주고, 동시에 들어온 같은 아이디는
     * 유니크 제약({@code uq_auth_identity_provider_subject}, {@code uq_player_nickname})이 막는다.
     */
    public PlayerSummary signup(String loginId, String rawPassword, String nickname, String rawEmail) {
        String subject = loginId.trim();
        String email = PasswordResetService.normalizeEmail(rawEmail);
        String nick = nickname == null || nickname.isBlank()
                ? PENDING_NICKNAME_PREFIX + UUID.randomUUID().toString().replace("-", "").substring(0, 12)
                : nickname.trim();
        if (nickname != null && !nickname.isBlank() && nick.length() > 8) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "닉네임은 1~8글자로 입력해 주세요.");
        }
        if (identities.existsByProviderAndProviderSubject(AuthProvider.LOCAL, subject)) {
            throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "이미 쓰고 있는 아이디입니다.");
        }
        if (players.existsByNickname(nick)) {
            throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "이미 쓰고 있는 닉네임입니다.");
        }
        if (email != null && db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE email = ?)").param(email).query(Boolean.class).single()) {
            throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "이미 가입한 이메일입니다.");
        }

        try {
            Account account = accounts.save(new Account(AccountRole.USER, AccountStatus.ACTIVE));
            identities.saveAndFlush(
                    new AuthIdentity(account, AuthProvider.LOCAL, subject, passwordEncoder.encode(rawPassword)));
            if (email != null) {
                db.sql("UPDATE accounts SET email = ? WHERE id = ?").params(email, account.getId()).update();
            }
            GamePlayer player = players.saveAndFlush(new GamePlayer(account, nick));
            db.sql("INSERT INTO inventory_stacks(player_id,item_definition_id) SELECT ?,id FROM item_definitions WHERE code='FRUIT' ON CONFLICT DO NOTHING").param(player.getId()).update();
            mainStory.enrollNewAccount(player.getId());
            return PlayerSummary.of(player);
        } catch (DataIntegrityViolationException e) {
            // 같은 순간에 같은 아이디·닉네임·이메일로 두 번 들어온 경우. 어느 쪽인지는 밝히지 않는다.
            throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "이미 쓰고 있는 아이디, 닉네임 또는 이메일입니다.");
        }
    }

    /**
     * 로그인. 성공하면 세션에 넣을 {@link PlayerPrincipal} 을 돌려준다.
     *
     * <p>없는 아이디 · 틀린 비밀번호 · 정지된 계정 모두 같은 코드와 같은 메시지로 거절한다.
     * 어떤 아이디가 있는지 알려 주지 않기 위해서다.
     */
    public PlayerPrincipal login(String loginId, String rawPassword) {
        AuthIdentity identity = identities
                .findByProviderAndProviderSubject(AuthProvider.LOCAL, loginId.trim())
                .orElse(null);

        String hash = identity == null || identity.getPasswordHash() == null ? decoyHash : identity.getPasswordHash();
        boolean passwordMatches = passwordEncoder.matches(rawPassword, hash);
        if (identity == null || !passwordMatches) {
            throw invalidCredentials();
        }

        Account account = identity.getAccount();
        if (account.getStatus() != AccountStatus.ACTIVE) {
            throw invalidCredentials();
        }
        GamePlayer player = players.findByAccountId(account.getId()).orElseThrow(this::invalidCredentials);
        // 비밀번호가 맞을 때만 정지 사실을 알려 준다 (아이디 존재 여부를 흘리지 않게)
        restrictions.orderedStream().forEach(r -> r.check(player.getId()));

        identity.markLoggedIn(Instant.now());
        return new PlayerPrincipal(account.getId(), player.getId(), player.getNickname());
    }

    /**
     * 세션에 저장할 {@code Authentication}. 권한은 로그인 시점의 계정 역할에서 가져온다.
     *
     * <p>역할은 바뀔 수 있어서 {@link PlayerPrincipal} 에 넣지 않고 토큰 권한으로만 둔다.
     */
    @Transactional(readOnly = true)
    public UsernamePasswordAuthenticationToken authenticationFor(PlayerPrincipal principal) {
        AccountRole role = accounts.findById(principal.accountId())
                .map(Account::getRole)
                .orElseThrow(this::invalidCredentials);
        return UsernamePasswordAuthenticationToken.authenticated(principal, null,
                List.of(new SimpleGrantedAuthority("ROLE_" + role.name())));
    }

    /** {@code GET /api/v1/me}. 코인 잔액처럼 바뀌는 값은 세션이 아니라 DB 에서 읽는다. */
    @Transactional(readOnly = true)
    public MeResponse me(PlayerPrincipal principal) {
        GamePlayer player = requirePlayer(principal.playerId());
        return new MeResponse(AccountSummary.of(player.getAccount()), PlayerSummary.of(player));
    }

    /** 주민 만들기에서 입력한 이름이 이미 사용 중인지 조회한다. */
    @Transactional(readOnly = true)
    public boolean nicknameAvailable(PlayerPrincipal principal, String rawNickname) {
        String nickname = rawNickname == null ? "" : rawNickname.trim();
        if (nickname.isEmpty() || nickname.length() > 8) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "닉네임은 1~8글자로 입력해 주세요.");
        }
        return nickname.equals(requirePlayer(principal.playerId()).getNickname()) || !players.existsByNickname(nickname);
    }

    /** 주민 만들기에서 고른 이름을 회원 닉네임에 반영한다. */
    public PlayerPrincipal rename(PlayerPrincipal principal, String rawNickname) {
        String nickname = rawNickname == null ? "" : rawNickname.trim();
        if (nickname.isEmpty() || nickname.length() > 8) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "닉네임은 1~8글자로 입력해 주세요.");
        }
        if (nickname.equals(principal.nickname())) {
            return principal;
        }
        boolean configured = db.sql("""
                SELECT EXISTS(
                    SELECT 1 FROM player_customization
                     WHERE player_id = ? AND base_look <> '{}'::jsonb
                )
                """).param(principal.playerId()).query(Boolean.class).single();
        if (configured) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION,
                    "캐릭터 생성 뒤에는 마이페이지에서 닉네임을 변경해 주세요.");
        }
        if (players.existsByNickname(nickname)) {
            throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "'" + nickname + "'은(는) 이미 다른 주민이 쓰는 이름이에요. 다른 이름을 입력해 주세요.");
        }

        try {
            int updated = db.sql("""
                    UPDATE players
                       SET nickname = ?, row_version = row_version + 1, updated_at = now()
                     WHERE id = ?
                    """).params(nickname, principal.playerId()).update();
            if (updated != 1) {
                throw ApiV1Exception.notFound();
            }
        } catch (DataIntegrityViolationException e) {
            throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "'" + nickname + "'은(는) 이미 다른 주민이 쓰는 이름이에요. 다른 이름을 입력해 주세요.");
        }
        renameDefaultHome(principal.playerId(), nickname);
        events.publishEvent(new NicknameChanged(principal.playerId(), nickname));
        return new PlayerPrincipal(principal.accountId(), principal.playerId(), nickname);
    }

    /**
     * 마이페이지 닉네임 변경. 플레이어 잠금 안에서 이름과 10,000냥을 함께 바꾼다.
     * 멱등 (13번 9-3): 같은 Idempotency-Key 재전송은 처음 응답 · 원장 1행, 같은 키 다른 이름은 409.
     */
    public PlayerPrincipal paidRename(PlayerPrincipal principal, String rawNickname, String idempotencyKey) {
        String nickname = rawNickname == null ? "" : rawNickname.trim();
        if (nickname.isEmpty() || nickname.length() > 8) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "닉네임은 1~8글자로 입력해 주세요.");
        }
        UUID player = db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(principal.playerId()).query(UUID.class).optional()
                .orElseThrow(ApiV1Exception::notFound);
        BusinessOperations.Result result;
        try {
            result = operations.execute(player, "NICKNAME_CHANGE", idempotencyKey, "nickname:" + nickname, 200, op -> {
                String current = db.sql("SELECT nickname FROM players WHERE id = ?").param(player).query(String.class).single();
                if (nickname.equals(current)) return java.util.Map.of("nickname", nickname, "charged", false);
                boolean taken = db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE nickname = ? AND id <> ?)").params(nickname, player)
                        .query(Boolean.class).single();
                if (taken) throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "이미 사용 중인 닉네임입니다.");
                long balance = db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
                if (balance < NICKNAME_CHANGE_COST) {
                    throw ApiV1Exception.detailed(ErrorCode.INSUFFICIENT_COIN, "닉네임 변경에는 10,000냥이 필요합니다.",
                            "price", NICKNAME_CHANGE_COST, "coinBalance", balance);
                }
                long after = ledger.debit(player, NICKNAME_CHANGE_COST, CoinReasonType.NICKNAME_CHANGE, op, op, CoinLegType.PRIMARY);
                try {
                    db.sql("UPDATE players SET nickname = ?, row_version = row_version + 1, updated_at = now() WHERE id = ?")
                            .params(nickname, player).update();
                } catch (DataIntegrityViolationException e) {
                    throw ApiV1Exception.of(ErrorCode.ALREADY_CLAIMED, "이미 사용 중인 닉네임입니다.");
                }
                renameDefaultHome(player, nickname);
                return java.util.Map.of("nickname", nickname, "charged", true, "coinBalance", after);
            });
        } catch (ApiProblem e) {
            // 멱등 키 · 원장 오류를 이 API 의 v1 오류 봉투로
            ErrorCode code = switch (e.code()) {
                case "IDEMPOTENCY_KEY_REUSED" -> ErrorCode.IDEMPOTENCY_KEY_REUSED;
                case "INSUFFICIENT_COIN" -> ErrorCode.INSUFFICIENT_COIN;
                default -> ErrorCode.INVALID_REQUEST;
            };
            throw new ApiV1Exception(code, e.getMessage(), e.details());
        }
        String renamed = result.body().path("nickname").asString(nickname);
        if (result.body().path("charged").asBoolean(false)) {
            events.publishEvent(new NicknameChanged(principal.playerId(), renamed));
        }
        return new PlayerPrincipal(principal.accountId(), principal.playerId(), renamed);
    }

    private void renameDefaultHome(UUID player, String newName) {
        db.sql("""
                UPDATE property_parcels SET name = ?
                 WHERE parcel_code LIKE 'HOMESITE-%'
                   AND id IN (SELECT pi.parcel_id FROM property_instances pi
                              JOIN owned_assets oa ON oa.id = pi.owned_asset_id
                             WHERE oa.owner_player_id = ? AND pi.released_at IS NULL)
                """).params(newName + "의 집", player).update();
    }

    /**
     * 마이페이지 비밀번호 재설정. 아이디 · 비밀번호 로그인 계정만, 지금 비밀번호가 맞아야 바꾼다.
     * 지금 세션은 그대로 둔다.
     */
    public void changePassword(PlayerPrincipal principal, String currentPassword, String newPassword) {
        String next = checkNewPassword(newPassword);
        AuthIdentity identity = identities.findFirstByAccountIdAndProvider(principal.accountId(), AuthProvider.LOCAL)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION,
                        "아이디 · 비밀번호로 로그인하는 계정만 비밀번호를 바꿀 수 있어요."));
        if (currentPassword == null || !passwordEncoder.matches(currentPassword, identity.getPasswordHash())) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "지금 비밀번호가 맞지 않아요.");
        }
        identity.changePasswordHash(passwordEncoder.encode(next));
    }

    /** 새 비밀번호 길이 확인 (마이페이지 변경 · 비밀번호 찾기 공통). BCrypt 는 72바이트 뒤를 버린다. */
    static String checkNewPassword(String newPassword) {
        String next = newPassword == null ? "" : newPassword;
        if (next.length() < 8 || next.length() > 64) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "새 비밀번호는 8~64자로 써 주세요.");
        }
        if (next.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "비밀번호는 UTF-8 기준 72바이트까지 쓸 수 있어요.");
        }
        return next;
    }

    @Transactional(readOnly = true)
    public GamePlayer requirePlayer(UUID playerId) {
        return players.findById(playerId).orElseThrow(ApiV1Exception::notFound);
    }

    /** 없는 아이디·틀린 비밀번호·정지 계정이 구분되지 않도록 항상 같은 예외를 쓴다. */
    private ApiV1Exception invalidCredentials() {
        return ApiV1Exception.of(ErrorCode.AUTH_REQUIRED, "아이디 또는 비밀번호가 올바르지 않습니다.");
    }
}
