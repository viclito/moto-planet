package com.motoplanet.auth;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PublicPolicyController {

    private static final String BASE_STYLE = """
            body {
              margin: 0;
              font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
              background: linear-gradient(180deg, #f4f1e6 0%, #eceee8 52%, #e6ebe3 100%);
              color: #2c302e;
              min-height: 100vh;
              padding: 40px 20px;
              box-sizing: border-box;
            }
            main {
              max-width: 720px;
              margin: 0 auto;
              background: #ffffff;
              border: 1px solid rgba(44, 48, 46, 0.08);
              border-radius: 24px;
              padding: 32px;
              box-shadow: 0 8px 24px rgba(44, 48, 46, 0.06);
              line-height: 1.65;
            }
            h1 { margin-top: 0; font-size: 28px; }
            h2 { margin-top: 24px; font-size: 18px; }
            a { color: #3b6e8c; }
            """;

    @GetMapping(value = "/privacy", produces = MediaType.TEXT_HTML_VALUE)
    public String privacyPolicy() {
        return """
                <!doctype html>
                <html lang="en">
                <head>
                  <meta charset="utf-8" />
                  <meta name="viewport" content="width=device-width, initial-scale=1" />
                  <title>Moto Planet — Privacy Policy</title>
                  <style>%s</style>
                </head>
                <body>
                  <main>
                    <h1>Privacy Policy</h1>
                    <p>Moto Planet collects only the information required to manage your account, vehicles, and motorcycle service bookings.</p>
                    <h2>Data We Store</h2>
                    <ul>
                      <li>Account profile details (email, username, display name, optional Google profile picture).</li>
                      <li>Vehicle garage records you choose to add (make, model, year, plate number, VIN, mileage, notes).</li>
                      <li>Service job requests, status updates, and cost estimates.</li>
                    </ul>
                    <h2>Security & Retention</h2>
                    <p>Passwords are stored using BCrypt hashing. Sessions use stateless signed JWT tokens. We do not sell your personal data to third parties.</p>
                    <h2>Account Deletion</h2>
                    <p>You can permanently delete your account and associated records at any time from inside the app or by reading the <a href="/delete-account">Delete Account</a> guide.</p>
                  </main>
                </body>
                </html>
                """.formatted(BASE_STYLE);
    }

    @GetMapping(value = "/delete-account", produces = MediaType.TEXT_HTML_VALUE)
    public String deleteAccountGuide() {
        return """
                <!doctype html>
                <html lang="en">
                <head>
                  <meta charset="utf-8" />
                  <meta name="viewport" content="width=device-width, initial-scale=1" />
                  <title>Moto Planet — Delete Account</title>
                  <style>%s</style>
                </head>
                <body>
                  <main>
                    <h1>Delete Your Account</h1>
                    <p>You can permanently delete your Moto Planet account directly inside the application:</p>
                    <ol>
                      <li>Sign in to Moto Planet.</li>
                      <li>Open the <strong>Account</strong> tab.</li>
                      <li>Click <strong>Delete Account</strong> and confirm the permanent removal.</li>
                    </ol>
                    <p>Deleting your account immediately removes your user profile, saved vehicles, and service jobs via <code>DELETE /api/auth/me</code>.</p>
                    <p><a href="/privacy">View Privacy Policy</a></p>
                  </main>
                </body>
                </html>
                """.formatted(BASE_STYLE);
    }
}
