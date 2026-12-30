package com.motoplanet.auth;

import java.time.Instant;
import java.util.UUID;

public final class AuthDtos {

    private AuthDtos() {}

    public record UserSummary(
            UUID id,
            String email,
            String username,
            String displayName,
            String avatarUrl,
            UserRole role,
            Instant createdAt
    ) {
        public static UserSummary from(UserAccount user) {
            return new UserSummary(
                    user.getId(),
                    user.getEmail(),
                    user.getUsername(),
                    user.getDisplayName(),
                    user.getAvatarUrl(),
                    user.getRole(),
                    user.getCreatedAt()
            );
        }
    }

    public record AuthResponse(String accessToken, UserSummary user) {}

    public record RegisterRequest(
            String username,
            String email,
            String password,
            String displayName,
            UserRole role,
            String inviteCode
    ) {}

    public record LoginRequest(String identifier, String password) {}

    public record GoogleTokenRequest(String idToken, UserRole role, String inviteCode) {}

    public record GoogleCodeRequest(
            String code,
            String redirectUri,
            String codeVerifier,
            UserRole role,
            String inviteCode
    ) {}

    public record ErrorResponse(String message) {}
}
