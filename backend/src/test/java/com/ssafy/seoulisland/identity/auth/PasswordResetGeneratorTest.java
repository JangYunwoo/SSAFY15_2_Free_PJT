package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.security.SecureRandom;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.admin.AdminProgressFill;

class PasswordResetGeneratorTest {
    @Test
    void resetResponseIsNotCached() {
        PasswordResetService service = mock(PasswordResetService.class);
        when(service.reset("resident", "a@example.com")).thenReturn("ABC123abc456");
        AuthController controller = new AuthController(mock(AuthService.class), mock(AdminProgressFill.class), service,
                mock(SessionAudit.class));

        var response = controller.requestPasswordReset(new AuthDtos.PasswordResetRequest("resident", "a@example.com"));
        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getHeaders().getCacheControl()).isEqualTo("no-store");
        assertThat(response.getBody().temporaryPassword()).isEqualTo("ABC123abc456");
    }

    @Test
    void generatesBothLengthBoundariesUsingAlphanumericCharacters() {
        SecureRandom random = mock(SecureRandom.class);
        when(random.nextInt(9)).thenReturn(0, 8);
        when(random.nextInt(62)).thenReturn(0);

        assertThat(PasswordResetService.generatePassword(random)).isEqualTo("A".repeat(12));
        assertThat(PasswordResetService.generatePassword(random)).isEqualTo("A".repeat(20));
    }
}
