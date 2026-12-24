# Academy email launch checks

Admissions keep using the current SMTP account and verified From identity. For replies to go to a different monitored Academy mailbox, set optional `PAI_ACADEMY_REPLY_TO` to one approved mailbox (plain email address, no display name). Leave it unset to keep replies routed as before. Set `PAI_PUBLIC_BASE_URL` to the approved HTTPS website origin; activation never takes its host from a request.

New invitations keep the one-use bearer token in the link fragment; the activation page also accepts previously emailed query-format links and promptly removes the secret from the visible URL. Invitations expire after 72 hours. Existing verified learners use their current password and retain their role. New learners set their own password on the site; no password is ever emailed.

## Before enrollment opens
- Verify the authorized SMTP sender, monitored reply inbox, and canonical public origin privately. Never copy keys or real invites into logs or chat.
- With controlled staging mailboxes only, verify programme application, approval, invitation delivery and reply routing, claim with an existing account, new account activation, wrong-account rejection and expired/reused links.
- Staff should treat an admission failure as unresolved. Confirm the application is still pending before retrying; do not manually edit status or send passwords. SMTP relay acceptance is not proof of final inbox delivery. Do not promise a resend function.
- Application confirmation currently appears on screen; receipts, notification preferences and self-service password reset are not implemented. Add reset as a separate one-time, account-scoped flow with session revocation and abuse controls before promising recovery.

The live email origin must be exactly `https://prayerarmyinternational.com` or `https://www.prayerarmyinternational.com`. The default and production environments reject localhost, IP addresses, nonofficial hosts and nonstandard ports; invalid configuration fails closed. Only explicitly named staging/development environments may use a public preview hostname, and only test fixtures may generate a loopback URL.
