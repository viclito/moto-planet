package com.motoplanet.config;

import com.motoplanet.auth.JwtTokenService;
import java.security.Principal;
import java.util.List;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final JwtTokenService jwtTokenService;
    private final SecurityConfig securityConfig;

    public WebSocketConfig(JwtTokenService jwtTokenService, SecurityConfig securityConfig) {
        this.jwtTokenService = jwtTokenService;
        this.securityConfig = securityConfig;
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic");
        registry.setApplicationDestinationPrefixes("/app");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws/moto")
                .setAllowedOriginPatterns(securityConfig.getAllowedOriginPatterns().toArray(String[]::new));
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(new ChannelInterceptor() {
            @Override
            public Message<?> preSend(Message<?> message, MessageChannel channel) {
                StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
                if (accessor == null) {
                    return message;
                }

                if (StompCommand.CONNECT.equals(accessor.getCommand())) {
                    String authHeader = accessor.getFirstNativeHeader("Authorization");
                    if (authHeader == null || !authHeader.startsWith("Bearer ")) {
                        throw new AccessDeniedException("Missing Bearer token on STOMP CONNECT");
                    }
                    String token = authHeader.substring(7).trim();
                    JwtTokenService.VerifiedPrincipal verified = jwtTokenService.parseAndVerify(token);
                    var auth = new UsernamePasswordAuthenticationToken(
                            verified,
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_" + verified.role().name()))
                    );
                    accessor.setUser(auth);
                } else if (StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
                    String destination = accessor.getDestination();
                    Principal user = accessor.getUser();
                    if (destination != null && destination.startsWith("/topic/user.")) {
                        String[] parts = destination.split("\\.");
                        if (parts.length < 2 || user == null) {
                            throw new AccessDeniedException("Unauthorized subscription");
                        }
                        String targetUserId = parts[1];
                        String currentUserId = resolveUserId(user);
                        if (!targetUserId.equals(currentUserId)) {
                            throw new AccessDeniedException("Cannot subscribe to another user's channel");
                        }
                    } else if ("/topic/jobs".equals(destination)) {
                        if (!(user instanceof UsernamePasswordAuthenticationToken token)
                                || !(token.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal principal)
                                || !principal.role().isStaff()) {
                            throw new AccessDeniedException("Staff role required for /topic/jobs");
                        }
                    }
                }

                return message;
            }
        });
    }

    private String resolveUserId(Principal user) {
        if (user instanceof UsernamePasswordAuthenticationToken token
                && token.getPrincipal() instanceof JwtTokenService.VerifiedPrincipal principal) {
            return principal.userId().toString();
        }
        return user.getName();
    }
}
