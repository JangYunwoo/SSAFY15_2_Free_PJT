package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.LoanFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class AccountWithdrawalApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired AccountWithdrawalService service;
    record User(String login,String cookie,UUID account,UUID player) {}
    ApiClient api() { return new ApiClient(port); }
    User user() {
        var api=api(); String login="wd"+UUID.randomUUID().toString().replace("-","").substring(0,14);
        assertThat(api.send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",login.substring(0,8)),null).status()).isEqualTo(201);
        String cookie=api.send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
        var me=api.send("GET","/api/v1/me",null,cookie);
        return new User(login,cookie,UUID.fromString((String)me.child("account").get("id")),UUID.fromString((String)me.child("player").get("id")));
    }
    ApiClient.Res write(User u,String method,String path,Object body,boolean csrf) {
        var headers=new java.util.LinkedHashMap<String,String>(); headers.put("Cookie",u.cookie);
        headers.put("Idempotency-Key",UUID.randomUUID().toString());
        if(csrf) { var token=api().send("GET","/api/v1/auth/csrf",null,u.cookie).body(); headers.put((String)token.get("headerName"),(String)token.get("token")); }
        return api().sendWithHeaders(method,path,body,headers);
    }
    ApiClient.Res withdraw(User u,String confirmation,String password,boolean csrf) {
        return write(u,"DELETE","/api/v1/me/account",Map.of("confirmation",confirmation,"currentPassword",password),csrf);
    }
    long count(String sql,Object... args) { return jdbc.queryForObject(sql,Long.class,args); }

    @Test void withdrawal_reclaims_home_furniture_forgives_debt_and_invalidates_all_sessions() {
        User u=user(),other=user();
        jdbc.update("UPDATE players SET coin_balance=1000000 WHERE id=?",u.player);
        var bought=write(u,"POST","/api/v1/home-sites/purchase",Map.of("roof","pink","wall","cream"),true);
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);
        UUID house=UUID.fromString((String)bought.body().get("propertyId"));
        UUID space=jdbc.queryForObject("SELECT id FROM space_instances WHERE property_asset_id=? LIMIT 1",UUID.class,house);
        jdbc.update("INSERT INTO placed_assets(id,space_id,item_code,position_x,position_z) VALUES(?,?,'chair',0,0)",UUID.randomUUID(),space);
        jdbc.update("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,'chair',2)",u.player);
        UUID loan=LoanFixtures.active(JdbcClient.create(jdbc),u.player,100,10);
        long ledger=count("SELECT count(*) FROM coin_transactions WHERE player_id=?",u.player);
        String second=api().send("POST","/api/v1/auth/login",Map.of("loginId",u.login,"password","testpassword1"),null).cookie();
        assertThat(withdraw(u,"DELETE","testpassword1",true).status()).isEqualTo(204);
        assertThat(jdbc.queryForObject("SELECT status FROM accounts WHERE id=?",String.class,u.account)).isEqualTo("DELETED");
        assertThat(jdbc.queryForObject("SELECT lifecycle_status FROM owned_assets WHERE id=?",String.class,house)).isEqualTo("BURNED");
        assertThat(count("SELECT count(*) FROM property_instances WHERE owned_asset_id=? AND released_at IS NOT NULL",house)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM placed_assets WHERE space_id=?",space)).isZero();
        assertThat(count("SELECT count(*) FROM customization_stock WHERE player_id=?",u.player)).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM loans WHERE id=?",String.class,loan)).isEqualTo("FORGIVEN");
        assertThat(count("SELECT principal_left+interest_left FROM loans WHERE id=?",loan)).as("historical forgiven amounts").isEqualTo(110);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?",u.player)).isEqualTo(ledger);
        assertThat(count("SELECT count(*) FROM account_withdrawals WHERE player_id=?",u.player)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM spring_session WHERE principal_name=?",u.player.toString())).isZero();
        assertThat(api().send("GET","/api/v1/me",null,u.cookie).status()).isEqualTo(401);
        assertThat(api().send("GET","/api/v1/me",null,second).status()).isEqualTo(401);
        assertThat(api().send("POST","/api/v1/auth/login",Map.of("loginId",u.login,"password","testpassword1"),null).status()).isEqualTo(401);
        assertThat(api().send("GET","/api/v1/me",null,other.cookie).status()).isEqualTo(200);
    }

    @Test void confirmation_password_csrf_and_authentication_are_required_without_mutation() {
        User u=user();
        assertThat(withdraw(u,"DELETE","testpassword1",false).status()).isEqualTo(403);
        assertThat(withdraw(u,"NO","testpassword1",true).code()).isEqualTo("INVALID_CONFIRMATION");
        assertThat(withdraw(u,"DELETE","wrong",true).code()).isEqualTo("INVALID_CURRENT_PASSWORD");
        assertThat(jdbc.queryForObject("SELECT status FROM accounts WHERE id=?",String.class,u.account)).isEqualTo("ACTIVE");
        assertThat(count("SELECT count(*) FROM account_withdrawals WHERE player_id=?",u.player)).isZero();
    }

    @Test void administrators_cannot_delete_their_accounts_through_user_api() {
        User u=user(); jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=?",u.account);
        assertThat(withdraw(u,"DELETE","testpassword1",true).code()).isEqualTo("ACCOUNT_WITHDRAWAL_NOT_ALLOWED");
        assertThat(count("SELECT count(*) FROM accounts WHERE id=? AND status='ACTIVE'",u.account)).isEqualTo(1);
    }

    @Autowired AccountStatusCache accountStatus;
    /** 다른 서버에서 탈퇴한 경우: 이 서버는 "탈퇴 아님" 기억(기본 5초)이 끝나면 세션 정리 전이라도 막는다. */
    @Test void status_guard_rejects_old_sessions_even_if_session_cleanup_has_not_run() {
        User u=user(); jdbc.update("UPDATE accounts SET status='DELETED' WHERE id=?",u.account);
        accountStatus.evict(u.account); // 기억이 끝난 시점
        assertThat(api().send("GET","/api/v1/me",null,u.cookie).status()).isEqualTo(401);
        assertThat(api().send("GET","/api/v1/me",null,u.cookie).status()).as("탈퇴로 확인된 계정은 기억하지 않는다").isEqualTo(401);
    }

    /** 이 서버에서 탈퇴가 커밋되면 기억을 바로 지운다 — 세션 정리가 실패해도 다음 요청부터 막힌다. */
    @Test void withdrawal_on_this_server_forgets_the_remembered_status_at_once() {
        User u=user();
        assertThat(accountStatus.deleted(u.account)).isFalse();
        assertThat(withdraw(u,"DELETE","testpassword1",true).status()).isEqualTo(204);
        assertThat(accountStatus.deleted(u.account)).isTrue();
    }

    @Autowired AccountWithdrawalEnforcer enforcer;
    @Test void another_node_withdrawal_is_enforced_from_the_durable_record() {
        User u=user();
        jdbc.update("UPDATE accounts SET status='DELETED' WHERE id=?",u.account);
        jdbc.update("INSERT INTO account_withdrawals(account_id,player_id) VALUES(?,?)",u.account,u.player);
        enforcer.poll();
        assertThat(count("SELECT count(*) FROM spring_session WHERE principal_name=?",u.player.toString())).isZero();
        assertThat(api().send("GET","/api/v1/me",null,u.cookie).status()).isEqualTo(401);
    }

    @Autowired GitLabAccountService gitlab;
    @Test void gitlab_only_accounts_can_withdraw_without_local_password_and_cannot_sign_in_again() {
        User u=user();
        jdbc.update("UPDATE auth_identities SET provider='GITLAB',password_hash=NULL WHERE account_id=?",u.account);
        assertThat(withdraw(u,"DELETE","",true).status()).isEqualTo(204);
        org.assertj.core.api.Assertions.assertThatThrownBy(()->gitlab.signIn(u.login))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class);
        assertThat(count("SELECT count(*) FROM players WHERE account_id=?",u.account)).isEqualTo(1);
    }

    @Test void server_custodian_has_no_login_identity_and_cannot_withdraw() {
        var first=service.custodian();
        assertThat(service.custodian()).isEqualTo(first);
        assertThat(count("SELECT count(*) FROM server_design_custodian")).isEqualTo(1);
        var row=jdbc.queryForMap("SELECT account_id,player_id FROM server_design_custodian");
        UUID account=(UUID)row.get("account_id"), player=(UUID)row.get("player_id");
        assertThat(count("SELECT count(*) FROM auth_identities WHERE account_id=?",account)).isZero();
        org.assertj.core.api.Assertions.assertThatThrownBy(()->service.withdraw(new PlayerPrincipal(account,player,"서버보관"),"DELETE",null))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class);
    }
}
