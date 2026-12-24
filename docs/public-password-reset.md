# Public member and Academy password recovery

This feature is disabled by default, and **never changes staff sign-in**. It only supports active public accounts with a verified email and a member or student role. Help people with unverified accounts through the existing authorized account support process instead of trusting unverified addresses.

## Launch gate

1. Test the entire flow in staging, with a seeded, verified test account and a controlled SMTP sink. Confirm delivery and link privacy using a desktop and phone. Do not email real members as a deployment test.
2. Existing public accounts must be available (`PAI_PUBLIC_ACCOUNTS_ENABLED=true`). Migration 021 is additive and applies alongside the public identity migrations. Set these only through host secret settings: `PAI_PASSWORD_RESET_ENABLED=true`, `PAI_PASSWORD_RESET_SMTP_VERIFIED=true` after actual SMTP verification, and a unique `PAI_PASSWORD_RESET_TOKEN_SECRET` generated from 32 cryptographically random bytes (64 hex characters). Do not reuse signing/SMTP secrets or paste them into chat, Git, or shell history.
3. Set `PAI_PUBLIC_BASE_URL` to the approved canonical HTTPS origin and configure the existing `PAI_SMTP_HOST`, port (465 implicit TLS or 587 STARTTLS), authenticated user/password and verified `PAI_MAIL_FROM`. Confirm SPF/DKIM/DMARC with your mail provider. The canonical links do not use request-controlled host headers.
4. Run an independent Hostinger cron every minute from the application directory with the same protected runtime configuration as the web process: `node scripts/dispatch-public-password-resets.mjs`. No synchronous send runs during a browser request. If the worker is unavailable, links expire rather than being mailed late.

## Recovery behavior

- Requests always give the same receipt for known, unknown, unverified, rate-limited and cooling-down addresses. The durable outbox stores IDs and digests only, not an email address or plaintext reset token. The worker derives the token with a private secret and discards it after SMTP. A change to the user's email address invalidates an older request.
- The canonical fragment is read by the reset page, then cleared without being sent in an HTTP path or referrer. This script does not load third-party resources. Completion requires a new password of 12–128 characters and a valid single-use credential issued in the last 30 minutes. It revokes every existing public sign-in for the account; users must sign in again.
- One unexpired reset is permitted for a given account, with per-IP and keyed per-email request limits. Ephemeral rate metadata and expired reset credentials are purged by the worker.
- Delayed or ambiguous SMTP handoffs are not resent automatically. An account holder can request a fresh link after the original expires. Rotating the token secret invalidates pending link generation and pending email identity binding; plan a fresh request window. Do not import test credentials or tokens into production, and keep mail-provider click tracking disabled for recovery messages.

## Signed-in password changes

The member and Academy learner pages include a separate password-change screen. Active member or student accounts must supply their current password and choose a different password of 12–128 characters. The current and every other session, and outstanding reset links, are revoked atomically. Staff use their existing account settings: current password is required, all staff sessions are revoked, shared passkey users cannot change a staff password, and no unverified-email staff recovery is exposed.
