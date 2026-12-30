package com.motoplanet.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class GoogleTokenVerifierService {

    private final String googleClientId;
    private final String googleClientSecret;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;

    public GoogleTokenVerifierService(
            @Value("${app.google.client-id:}") String googleClientId,
            @Value("${app.google.client-secret:}") String googleClientSecret,
            ObjectMapper objectMapper
    ) {
        this.googleClientId = googleClientId == null ? "" : googleClientId.trim();
        this.googleClientSecret = googleClientSecret == null ? "" : googleClientSecret.trim();
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    public GoogleIdentity verifyIdToken(String idToken) {
        if (googleClientId.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Google Sign-In is not configured on this server."
            );
        }
        if (idToken == null || idToken.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Google ID token is required.");
        }

        try {
            String encoded = URLEncoder.encode(idToken.trim(), StandardCharsets.UTF_8);
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create("https://oauth2.googleapis.com/tokeninfo?id_token=" + encoded))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid Google ID token.");
            }

            JsonNode json = objectMapper.readTree(response.body());
            String aud = json.path("aud").asText("");
            if (!googleClientId.equals(aud)) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Google token audience mismatch.");
            }

            String sub = json.path("sub").asText("");
            String email = json.path("email").asText("");
            String name = json.path("name").asText(email);
            String picture = json.path("picture").asText(null);
            boolean emailVerified = "true".equalsIgnoreCase(json.path("email_verified").asText("true"));

            if (sub.isBlank() || email.isBlank()) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Google token missing required claims.");
            }
            if (!emailVerified) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Google email address is not verified.");
            }

            return new GoogleIdentity(sub, email, name.isBlank() ? email : name, picture);
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to verify Google Sign-In token.");
        }
    }

    public GoogleIdentity exchangeAuthCode(String code, String redirectUri, String codeVerifier) {
        if (googleClientId.isEmpty() || googleClientSecret.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Google OAuth code exchange is not configured on this server."
            );
        }
        if (code == null || code.isBlank() || redirectUri == null || redirectUri.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Authorization code and redirect URI are required.");
        }

        try {
            StringBuilder form = new StringBuilder();
            form.append("code=").append(URLEncoder.encode(code.trim(), StandardCharsets.UTF_8));
            form.append("&client_id=").append(URLEncoder.encode(googleClientId, StandardCharsets.UTF_8));
            form.append("&client_secret=").append(URLEncoder.encode(googleClientSecret, StandardCharsets.UTF_8));
            form.append("&redirect_uri=").append(URLEncoder.encode(redirectUri.trim(), StandardCharsets.UTF_8));
            form.append("&grant_type=authorization_code");
            if (codeVerifier != null && !codeVerifier.isBlank()) {
                form.append("&code_verifier=").append(URLEncoder.encode(codeVerifier.trim(), StandardCharsets.UTF_8));
            }

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create("https://oauth2.googleapis.com/token"))
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .timeout(Duration.ofSeconds(10))
                    .POST(HttpRequest.BodyPublishers.ofString(form.toString()))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Failed to exchange Google authorization code.");
            }

            JsonNode json = objectMapper.readTree(response.body());
            String idToken = json.path("id_token").asText("");
            if (idToken.isBlank()) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Google token response missing id_token.");
            }
            return verifyIdToken(idToken);
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to exchange Google authorization code.");
        }
    }

    public record GoogleIdentity(String sub, String email, String displayName, String avatarUrl) {}
}
