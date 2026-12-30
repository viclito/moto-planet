# Moto Planet

Cross-platform motorcycle workshop & service tracker scaffolded from the **bervic App Blueprint** (non-3D core):

- **`backend/`**: Java 21, Spring Boot 3.4, stateless JWT (`jjwt` 0.12.6), Google Sign-In verification, Spring Data JPA, Flyway migrations on PostgreSQL, STOMP over WebSocket (`/ws/moto`), Actuator (`/actuator/health`), and Render `Dockerfile`.
- **`client/`**: React 18, TypeScript, Vite 6, warm paper-and-amber pill design system, `lucide-react`, `@stomp/stompjs`, `@capgo/capacitor-social-login`, Capacitor config (`capacitor.config.ts`), and Electron wrapper (`electron/main.cjs`).
- **`render.yaml`**: Single Docker web service deployment targeting `backend/Dockerfile` with `PRESENCE_MODE=memory` and `REDIS_HEALTH_ENABLED=false`.

## Quick Start

1. Copy `.env.example` to `.env` and fill in your PostgreSQL, JWT secret, staff invite code, and Google OAuth credentials.
2. Run backend tests:
   ```bash
   cd backend
   mvn test
   ```
3. Run backend locally:
   ```bash
   cd backend
   mvn spring-boot:run
   ```
4. Install and run frontend:
   ```bash
   cd client
   npm install
   npm run dev
   ```
5. Build frontend for production:
   ```bash
   cd client
   npm run build
   ```

## Roles & Auth Endpoints

- Roles: `CUSTOMER` (default), `MECHANIC`, `ADMIN` (privileged roles require matching `STAFF_INVITE_CODE`).
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/google/token`
- `POST /api/auth/google/code`
- `GET /api/auth/me`
- `DELETE /api/auth/me`
- `GET /privacy`, `GET /delete-account` (public compliance pages)

## Domain Endpoints

- `GET/POST /api/vehicles`, `DELETE /api/vehicles/{id}`
- `GET/POST /api/jobs`, `PATCH /api/jobs/{id}/status`, `DELETE /api/jobs/{id}`
- WebSocket STOMP endpoint: `/ws/moto` (JWT required on `CONNECT`)
  - Staff channel: `/topic/jobs`
  - Customer channel: `/topic/user.{userId}.jobs`
