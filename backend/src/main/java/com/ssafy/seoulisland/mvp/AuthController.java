package com.ssafy.seoulisland.mvp;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class AuthController {
    private final AuthService auth;
    private final SecurityContextRepository contexts;

    public AuthController(AuthService auth, SecurityContextRepository contexts) { this.auth=auth; this.contexts=contexts; }

    record Signup(@Pattern(regexp="[a-zA-Z0-9_]{4,30}",message="아이디는 영문·숫자·밑줄 4~30자입니다.") @NotBlank String loginId,
                  @NotBlank @Size(min=8,max=72,message="비밀번호는 8~72자입니다.") String password,
                  @NotBlank @Size(max=20,message="닉네임은 1~20자입니다.") String nickname) {}
    record Login(@NotBlank @Size(max=30) String loginId, @NotBlank @Size(max=72) String password) {}

    @GetMapping("/auth/csrf")
    Map<String,String> csrf(CsrfToken token) {
        return Map.of("headerName",token.getHeaderName(),"token",token.getToken());
    }

    @PostMapping("/auth/signup")
    ResponseEntity<?> signup(@Valid @RequestBody Signup input) {
        if (input.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
            throw new ApiProblem(400,"INVALID_REQUEST","비밀번호는 UTF-8 기준 72바이트 이하여야 합니다.");
        return ResponseEntity.status(201).body(auth.signup(input.loginId(),input.password(),input.nickname().strip()));
    }

    @PostMapping("/auth/login")
    Map<String,Object> login(@Valid @RequestBody Login input, HttpServletRequest request, HttpServletResponse response) {
        if (input.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
            throw new ApiProblem(400,"INVALID_REQUEST","비밀번호는 UTF-8 기준 72바이트 이하여야 합니다.");
        String account = auth.authenticate(input.loginId(),input.password());
        request.getSession();
        request.changeSessionId();
        var authentication = UsernamePasswordAuthenticationToken.authenticated(account,null,List.of(new SimpleGrantedAuthority("ROLE_USER")));
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context,request,response);
        new HttpSessionCsrfTokenRepository().saveToken(null,request,response);
        return auth.me(UUID.fromString(account));
    }

    @PostMapping("/auth/logout")
    ResponseEntity<?> logout(Authentication authentication, HttpServletRequest request, HttpServletResponse response) {
        new SecurityContextLogoutHandler().logout(request,response,authentication);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    Map<String,Object> me(Authentication authentication) { return auth.me(UUID.fromString(authentication.getName())); }
}
