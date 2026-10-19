package com.ssafy.seoulisland;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;

// 실제 회원 DB로 인증하므로 Spring Boot의 임시 user/랜덤 비밀번호는 생성하지 않는다.
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
public class SeoulIslandApplication {

    public static void main(String[] args) {
        SpringApplication.run(SeoulIslandApplication.class, args);
    }
}
