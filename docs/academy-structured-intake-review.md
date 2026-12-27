# Standard application and supporting documents — review foundation
**Not mounted and not production-ready.** Continue the existing anonymous generic 202 intake, preserve historical IDs and do not expose an application reference or status to an unverified email/serial. Existing functionality unchanged.

## Standard journey
1. Profile and programme, retain name, email, optional phone, programme/course and motivation.
2. Verified applicant ownership, via approved active verified identity or one-time email link with opaque 32-byte hash-stored token, scoped restricted session (Secure, HttpOnly, SameSite Strict, host-only, short expiry, application-only). Generic mail request 202, durable outbox and distributed rate limits. Never use a sequential reference as authorization. No member/student login role granted by this.
3. Education background and selected supporting document criteria, versioned per programme/course under approved purpose; snapshot immutable criteria at application. Default no added mandatory fields. Collect neither national ID nor unnecessary sensitive information by default.
4. Review, submit, status in restricted session; consultant/authorized admissions administrator can review only necessary fields and clean document metadata. Required evidence must be verified before admission, never inferred from an attachment.
5. Offer, verified activation, permanent ID and course enrollment. No automatic admission or document publication.

## Code in this candidate
Pure validation, additive draft tables and an unmounted applicant document router requiring an independently verified ownership middleware BEFORE multipart parsing, and an injected approved scanner/current signature, retention worker readiness and two disabled feature gates. File allowlist PDF/JPEG/PNG determined from bytes; max 4 MB per file, max 3 and 12 MB per application; no original filenames, failed/unknown scan rejected, digest stored. Authorized staff attachment-only download with integrity check and metadata audit; expired, unknown scanner version or unrelated application IDs fail closed. No durable quarantine queue exists; only a synchronous approved scanner may accept new files. No external scanner chosen and no real file was accepted.

## Remaining mandatory integration
Implement verified-owner issuance and durable mail outbox; versioned criteria/configuration and ready-for-review transaction with scoped staff review; actual scanner integration/sandbox and approved privacy notice/retention/deletion worker; role and authorization reviews, quota and operational backup/restore; audit retention and review; synthetic full DB/browser tests, cross-account/route tampering, malware, expiry, fail closed, concurrent max size, replay/leaks. Activation requires official approvals and verified environment; do not simply set a flag. No production migration or processing, no email.
