package com.motoplanet.auth;

import com.motoplanet.shop.ShopMechanic;
import com.motoplanet.shop.ShopMechanicRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtTokenService jwtTokenService;
    private final UserRepository userRepository;
    private final ShopMechanicRepository mechanicRepository;

    public JwtAuthenticationFilter(
            JwtTokenService jwtTokenService,
            UserRepository userRepository,
            ShopMechanicRepository mechanicRepository
    ) {
        this.jwtTokenService = jwtTokenService;
        this.userRepository = userRepository;
        this.mechanicRepository = mechanicRepository;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7).trim();
            if (!token.isEmpty()) {
                try {
                    JwtTokenService.VerifiedPrincipal parsed = jwtTokenService.parseAndVerify(token);
                    UserAccount user = userRepository.findById(parsed.userId()).orElse(null);
                    if (user == null) {
                        SecurityContextHolder.clearContext();
                    } else {
                        UserRole liveRole = null;
                        Optional<ShopMechanic> rosterMatch =
                                mechanicRepository.findFirstByEmailIgnoreCaseAndActiveTrue(user.getEmail());
                        if (rosterMatch.isPresent()) {
                            liveRole = rosterMatch.get().getAccessRole() == null
                                    ? UserRole.MECHANIC
                                    : rosterMatch.get().getAccessRole();
                        } else if (user.getRole() == UserRole.ADMIN) {
                            // Keep owner ADMIN accounts accessible so owner cannot lock themselves out
                            liveRole = UserRole.ADMIN;
                        }

                        if (liveRole == null) {
                            // Instant mid-session cutoff when removed from Profile -> Team
                            SecurityContextHolder.clearContext();
                        } else {
                            JwtTokenService.VerifiedPrincipal principal = new JwtTokenService.VerifiedPrincipal(
                                    user.getId(), user.getEmail(), user.getDisplayName(), liveRole
                            );
                            List<SimpleGrantedAuthority> authorities = List.of(
                                    new SimpleGrantedAuthority("ROLE_" + liveRole.name())
                            );
                            UsernamePasswordAuthenticationToken authentication =
                                    new UsernamePasswordAuthenticationToken(principal, null, authorities);
                            SecurityContextHolder.getContext().setAuthentication(authentication);
                        }
                    }
                } catch (Exception ignored) {
                    SecurityContextHolder.clearContext();
                }
            }
        }
        filterChain.doFilter(request, response);
    }
}
