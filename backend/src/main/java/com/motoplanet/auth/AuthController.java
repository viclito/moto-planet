package com.motoplanet.auth;

import com.motoplanet.shop.ShopMechanic;
import com.motoplanet.shop.ShopMechanicRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final Pattern USERNAME_PATTERN = Pattern.compile("^[a-z0-9._-]{3,30}$");
    private static final UUID OWNER_MECHANIC_ID = UUID.fromString("11111111-1111-1111-1111-111111111101");

    private final UserRepository userRepository;
    private final ShopMechanicRepository mechanicRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenService jwtTokenService;
    private final GoogleTokenVerifierService googleVerifier;
    private final String staffCode;
    private final boolean allowGuest;

    public AuthController(
            UserRepository userRepository,
            ShopMechanicRepository mechanicRepository,
            PasswordEncoder passwordEncoder,
            JwtTokenService jwtTokenService,
            GoogleTokenVerifierService googleVerifier,
            @Value("${app.auth.staff-code:}") String staffCode,
            @Value("${app.auth.allow-guest:false}") boolean allowGuest
    ) {
        this.userRepository = userRepository;
        this.mechanicRepository = mechanicRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtTokenService = jwtTokenService;
        this.googleVerifier = googleVerifier;
        this.staffCode = staffCode == null ? "" : staffCode.trim();
        this.allowGuest = allowGuest;
    }

    @PostMapping("/register")
    @Transactional
    public ResponseEntity<AuthDtos.AuthResponse> register(@RequestBody AuthDtos.RegisterRequest request) {
        String username = request.username() == null ? "" : request.username().trim().toLowerCase(Locale.ROOT);
        String email = request.email() == null ? "" : request.email().trim().toLowerCase(Locale.ROOT);
        String password = request.password() == null ? "" : request.password();

        if (!USERNAME_PATTERN.matcher(username).matches()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Username must be 3-30 characters using lowercase letters, numbers, '.', '_' or '-'."
            );
        }
        if (email.isBlank() || !email.contains("@") || !email.contains(".")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid email address.");
        }
        if (password.length() < 6) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at least 6 characters.");
        }
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "An account with this email already exists.");
        }
        if (userRepository.existsByUsernameIgnoreCase(username)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "That username is already taken.");
        }

        boolean isBootstrap = userRepository.count() == 0;
        UserRole role;
        if (isBootstrap) {
            role = UserRole.ADMIN;
            bindOwnerMechanicEmailIfEmpty(email);
        } else {
            role = resolveAuthorizedRole(email, request.role(), request.inviteCode());
        }

        String displayName = (request.displayName() != null && !request.displayName().isBlank())
                ? request.displayName().trim()
                : username;

        UserAccount user = new UserAccount();
        user.setGoogleSub("local:" + UUID.randomUUID());
        user.setEmail(email);
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setDisplayName(displayName);
        user.setRole(role);

        UserAccount saved = userRepository.save(user);
        String token = jwtTokenService.createToken(saved);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new AuthDtos.AuthResponse(token, AuthDtos.UserSummary.from(saved)));
    }

    @PostMapping("/login")
    @Transactional
    public AuthDtos.AuthResponse login(@RequestBody AuthDtos.LoginRequest request) {
        String identifier = request.identifier() == null ? "" : request.identifier().trim();
        String password = request.password() == null ? "" : request.password();

        if (identifier.isBlank() || password.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter your email or username and password.");
        }

        UserAccount user = (identifier.contains("@")
                ? userRepository.findByEmailIgnoreCase(identifier)
                : userRepository.findByUsernameIgnoreCase(identifier.toLowerCase(Locale.ROOT)))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username/email or password."));

        if (user.getPasswordHash() == null) {
            throw new ResponseStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "This account uses Google Sign-In. Tap Google below."
            );
        }

        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username/email or password.");
        }

        // Enforce employee email allowlist on every sign-in (ADMIN always allowed so owner cannot be locked out)
        UserRole syncedRole = enforceExistingUserAccess(user);
        if (syncedRole != user.getRole()) {
            user.setRole(syncedRole);
            user = userRepository.save(user);
        }

        String token = jwtTokenService.createToken(user);
        return new AuthDtos.AuthResponse(token, AuthDtos.UserSummary.from(user));
    }

    @PostMapping("/google/token")
    @Transactional
    public AuthDtos.AuthResponse googleToken(@RequestBody AuthDtos.GoogleTokenRequest request) {
        GoogleTokenVerifierService.GoogleIdentity identity = googleVerifier.verifyIdToken(request.idToken());
        UserAccount user = upsertGoogleUser(identity, request.role(), request.inviteCode());
        String token = jwtTokenService.createToken(user);
        return new AuthDtos.AuthResponse(token, AuthDtos.UserSummary.from(user));
    }

    @PostMapping("/google/code")
    @Transactional
    public AuthDtos.AuthResponse googleCode(@RequestBody AuthDtos.GoogleCodeRequest request) {
        GoogleTokenVerifierService.GoogleIdentity identity = googleVerifier.exchangeAuthCode(
                request.code(),
                request.redirectUri(),
                request.codeVerifier()
        );
        UserAccount user = upsertGoogleUser(identity, request.role(), request.inviteCode());
        String token = jwtTokenService.createToken(user);
        return new AuthDtos.AuthResponse(token, AuthDtos.UserSummary.from(user));
    }

    @PostMapping("/guest")
    @Transactional
    public ResponseEntity<AuthDtos.AuthResponse> guestLogin() {
        if (!allowGuest) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Guest sign-in is disabled.");
        }
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        UserAccount guest = new UserAccount();
        guest.setGoogleSub("guest:" + UUID.randomUUID());
        guest.setEmail("guest-" + suffix + "@motoplanet.local");
        guest.setUsername("guest_" + suffix);
        guest.setDisplayName("Guest Rider");
        guest.setRole(UserRole.CUSTOMER);
        UserAccount saved = userRepository.save(guest);
        String token = jwtTokenService.createToken(saved);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new AuthDtos.AuthResponse(token, AuthDtos.UserSummary.from(saved)));
    }

    @GetMapping("/me")
    public AuthDtos.UserSummary me(Authentication authentication) {
        UserAccount user = requireCurrentUser(authentication);
        // Ensure a removed employee loses active session access immediately
        enforceExistingUserAccess(user);
        return AuthDtos.UserSummary.from(user);
    }

    @DeleteMapping("/me")
    @Transactional
    public ResponseEntity<Void> deleteMe(Authentication authentication) {
        UserAccount user = requireCurrentUser(authentication);
        userRepository.delete(user);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<AuthDtos.ErrorResponse> handleStatusException(ResponseStatusException ex) {
        String message = ex.getReason() != null ? ex.getReason() : "Request failed.";
        return ResponseEntity.status(ex.getStatusCode()).body(new AuthDtos.ErrorResponse(message));
    }

    private UserAccount requireCurrentUser(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal principal)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required.");
        }
        return userRepository.findById(principal.userId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account not found."));
    }

    private UserAccount upsertGoogleUser(
            GoogleTokenVerifierService.GoogleIdentity identity,
            UserRole requestedRole,
            String inviteCode
    ) {
        String normalizedEmail = identity.email().toLowerCase(Locale.ROOT);
        UserAccount user = userRepository.findByGoogleSub(identity.sub())
                .or(() -> userRepository.findByEmailIgnoreCase(normalizedEmail))
                .orElse(null);

        if (user == null) {
            boolean isBootstrap = userRepository.count() == 0;
            UserRole role;
            if (isBootstrap) {
                role = UserRole.ADMIN;
                bindOwnerMechanicEmailIfEmpty(normalizedEmail);
            } else {
                role = resolveAuthorizedRole(normalizedEmail, requestedRole, inviteCode);
            }
            user = new UserAccount();
            user.setGoogleSub(identity.sub());
            user.setEmail(normalizedEmail);
            user.setDisplayName(identity.displayName());
            user.setAvatarUrl(identity.avatarUrl());
            user.setRole(role);
            return userRepository.save(user);
        }

        // Enforce employee email allowlist on returning Google users too
        UserRole syncedRole = enforceExistingUserAccess(user);
        user.setRole(syncedRole);

        if (user.getGoogleSub() == null || user.getGoogleSub().startsWith("local:")) {
            user.setGoogleSub(identity.sub());
        }
        if (identity.avatarUrl() != null && !identity.avatarUrl().isBlank()) {
            user.setAvatarUrl(identity.avatarUrl());
        }
        if (user.getDisplayName() == null || user.getDisplayName().isBlank()) {
            user.setDisplayName(identity.displayName());
        }
        return userRepository.save(user);
    }

    private UserRole enforceExistingUserAccess(UserAccount user) {
        Optional<ShopMechanic> rosterMatch = mechanicRepository.findFirstByEmailIgnoreCaseAndActiveTrue(user.getEmail());
        if (rosterMatch.isPresent()) {
            UserRole assigned = rosterMatch.get().getAccessRole();
            return assigned == null ? UserRole.MECHANIC : assigned;
        }
        // Keep existing owner ADMIN accounts accessible even before roster email is edited
        if (user.getRole() == UserRole.ADMIN) {
            bindOwnerMechanicEmailIfEmpty(user.getEmail().toLowerCase(Locale.ROOT));
            return UserRole.ADMIN;
        }
        throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Access denied. Your email is not authorized for Moto Planet. Ask the owner to add your email in Profile → Team."
        );
    }

    private UserRole resolveAuthorizedRole(String email, UserRole requestedRole, String inviteCode) {
        Optional<ShopMechanic> rosterMatch = mechanicRepository.findFirstByEmailIgnoreCaseAndActiveTrue(email);
        if (rosterMatch.isPresent()) {
            UserRole assigned = rosterMatch.get().getAccessRole();
            return assigned == null ? UserRole.MECHANIC : assigned;
        }
        // Strict email allowlist only — invite code bypass disabled so only Profile -> Team emails can enter
        throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Access denied. Only authorized Moto Planet team emails can sign in. Ask the owner to add your email in Profile → Team."
        );
    }

    private void bindOwnerMechanicEmailIfEmpty(String email) {
        mechanicRepository.findById(OWNER_MECHANIC_ID).ifPresent(owner -> {
            if (owner.getEmail() == null || owner.getEmail().isBlank()) {
                owner.setEmail(email);
                owner.setAccessRole(UserRole.ADMIN);
                mechanicRepository.save(owner);
            }
        });
    }

    private boolean constantTimeEquals(String a, String b) {
        return MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8)
        );
    }
}
