# Prayer Army Attendance Summary Mail

Disabled by default. On the first official transition from an open service to closed after enablement, the application queues an aggregate snapshot in the same transaction. No SMTP is called by the close request. A reopened service does not create a second automatic report. Cancelled or merely scheduled services do not generate mail. No reports are backfilled automatically.

The summary contains counts and Ghana-time timestamps only, with separate confirmed roster marks, staff-entered unnamed guests, and self-reported **managed tablet** arrivals. Never sum those sources. The PDF uses the exact approved round logo bundled from the live public website and makes no network or external PDF requests. Service title, location, names, phone numbers and member identifiers are not in the report.

## Enable only after review

1. Verify the organization controls both `info@prayerarmyinternational.com` and `prayerarmyinternational@gmail.com`. Confirm provider sign-in, permission to send from the church mailbox, SPF/DKIM/DMARC and the draft/PDF separately with the owner. Do not send a verification or test message to a real recipient without its separate authorization.
2. Configure the hosting secret store using existing `PAI_SMTP_HOST`, `PAI_SMTP_PORT` (587 with STARTTLS or 465), `PAI_SMTP_USER`, `PAI_SMTP_PASS`, and `PAI_MAIL_FROM`. SMTP user and From must exactly be `info@prayerarmyinternational.com`. Add `PAI_ATTENDANCE_SUMMARY_TO=prayerarmyinternational@gmail.com`, `PAI_ATTENDANCE_SUMMARY_MAILBOX_VERIFIED=true` only after verification, and `PAI_ATTENDANCE_SUMMARY_ENABLED=true`. No recipient is editable in the application or derived from attendance. Never write mailbox credentials in Git, chat or a cron command.
3. The named Site Owner reviews the fixed addresses under **Church Management → Attendance → Attendance email summaries** and explicitly enables delivery. This is separate from attendance or APK activation.
4. Schedule the Hostinger cron to run, from the current app directory with the same private runtime environment, every 1–5 minutes: `node scripts/dispatch-attendance-summaries.mjs`. This worker claims a bounded batch, is safe if cron overlaps, and is independent of Passenger web-process pauses. The app's database credentials must be available to the cron user. If scheduling is unavailable, reports remain queued rather than sending from requests.

## Delivery and recovery

“Accepted” means local SMTP-provider acceptance, not proof of inbox delivery. The stable Message-ID is `<attendance-SESSION_UUID@prayerarmyinternational.com>`. Only known temporary failures before SMTP DATA are automatically retried (at most three attempts). A timeout after DATA or an interrupted worker is recorded as uncertain and is **not** resent automatically. Verify the provider log and recipient mailbox before considering a manual resend. Disabling summaries in the Owner UI cancels pending rows but cannot recall a message already transmitting. The verified environment flag is also an emergency stop. Read the status counts without exposing server errors or mailbox secrets.

Local tests use a loopback-only fake SMTP server and synthetic aggregate records. This validates PDF generation and provider acceptance handling, not real mailbox credentials, delivery, Hostinger cron, or production configuration.
