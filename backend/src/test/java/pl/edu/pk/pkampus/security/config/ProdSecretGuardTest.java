package pl.edu.pk.pkampus.security.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.env.Environment;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ProdSecretGuardTest {

    @Mock
    private Environment environment;

    private ProdSecretGuard guard(String jwtSecret, String emailTokenSecret, String cardHmacSecret) {
        ProdSecretGuard guard = new ProdSecretGuard(environment);
        ReflectionTestUtils.setField(guard, "jwtSecret", jwtSecret);
        ReflectionTestUtils.setField(guard, "emailTokenSecret", emailTokenSecret);
        ReflectionTestUtils.setField(guard, "cardHmacSecret", cardHmacSecret);
        return guard;
    }

    private static final String CUSTOM_JWT =
            "custom-jwt-secret-12345678901234567890123456";
    private static final String CUSTOM_EMAIL =
            "custom-email-secret-12345678901234567890";
    private static final String CUSTOM_CARD =
            "custom-card-hmac-secret-12345678901234567890";

    @Test
    void shouldRejectDevJwtSecretOnProdProfile() {
        // Arrange
        when(environment.getActiveProfiles()).thenReturn(new String[]{"prod"});

        // Act & Assert
        IllegalStateException ex = assertThrows(IllegalStateException.class, () ->
                guard(ProdSecretGuard.DEV_JWT_SECRET, CUSTOM_EMAIL, CUSTOM_CARD).guard());
        assertTrue(ex.getMessage().contains("jwt.secret"));
    }

    @Test
    void shouldRejectDevEmailTokenSecretOnProdProfile() {
        // Arrange
        when(environment.getActiveProfiles()).thenReturn(new String[]{"prod"});

        // Act & Assert
        IllegalStateException ex = assertThrows(IllegalStateException.class, () ->
                guard(CUSTOM_JWT, ProdSecretGuard.DEV_EMAIL_TOKEN_SECRET, CUSTOM_CARD).guard());
        assertTrue(ex.getMessage().contains("email-token-secret"));
    }

    @Test
    void shouldRejectDevCardHmacSecretOnProdProfile() {
        // Arrange
        when(environment.getActiveProfiles()).thenReturn(new String[]{"prod"});

        // Act & Assert
        IllegalStateException ex = assertThrows(IllegalStateException.class, () ->
                guard(CUSTOM_JWT, CUSTOM_EMAIL, ProdSecretGuard.DEV_CARD_HMAC_SECRET).guard());
        assertTrue(ex.getMessage().contains("card.hmac-secret"));
    }

    @Test
    void shouldAllowCustomSecretsOnProdProfile() {
        // Arrange
        when(environment.getActiveProfiles()).thenReturn(new String[]{"prod"});

        // Act & Assert
        assertDoesNotThrow(() -> guard(CUSTOM_JWT, CUSTOM_EMAIL, CUSTOM_CARD).guard());
    }

    @Test
    void shouldAllowDevSecretsOnNonProdProfile() {
        // Arrange
        when(environment.getActiveProfiles()).thenReturn(new String[]{"test"});

        // Act & Assert
        assertDoesNotThrow(() -> guard(
                ProdSecretGuard.DEV_JWT_SECRET,
                ProdSecretGuard.DEV_EMAIL_TOKEN_SECRET,
                ProdSecretGuard.DEV_CARD_HMAC_SECRET).guard());
    }
}
