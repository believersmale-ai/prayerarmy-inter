# Entrance check-in rollout

Gate check-in is disabled unless `PAI_CHURCH_GATE_ENABLED=true`. Enable it first on a staging instance with the same database engine and HTTPS termination as production. Startup applies the additive `016_church_gate.sql` migration when enabled. The existing staff register and member-account check-in routes are not replaced.

1. With a named Owner or Registrar account, open **Church Management → Attendance** and open the service register.
2. Under **Gate arrivals**, select **Pair an entrance device**. Enter the one-time code in the kiosk app within five minutes. Do not sign into the staff console on the gate tablet. Pairing is scoped to this service, not the staff account.
3. Test a sample member, visitor, and household. The gate shows the same receipt on success; only the staff register shows the match status and masked phone. Group size is reported headcount, not confirmation that particular members are present.
4. Check that owner/registrar can review and that the usher/member/gate credentials cannot see the private list. Disconnect the device or close the service, then confirm the device cannot submit further check-ins.
5. Before opening real collection, tell arrivals who can see their details, why they are collected and how to use assisted check-in. Confirm the organization's attendance-data retention policy. The migration does not delete existing records; configure operational retention before collecting personal data.

## App contract

- `POST /api/church-gate/pair`: `{"setup_code":"..."}` returns `{"device_token":"...","service":{"title":"...","location":null}}`. Keep the credential in platform-backed secure storage; never put it in URLs or logs.
- `POST /api/church-gate/arrivals`: Bearer device credential and `{"request_id":"UUID","name":"Full Name","phone":"0205550110","kind":"member","group_size":1}`. Kind is `member` or `visitor`, count includes the person entering the details, and the server assigns the UTC check-in time.
- Retry an uncertain result with the same UUID, never a new one. Identical name and canonical phone in the same service are also deduplicated. A corrected entry needs staff review. Only the server acknowledgement means a submission was received. Do not silently accept unconfirmed offline arrivals.
- A 401 invalidates the device session: pair again. A 429 is temporary; retry with the same UUID. Pairing may expire at the service end or after 12 hours, whichever is earlier. Closing/cancelling the service or revoking a device invalidates its token.

## Dedicated tablets, automatic opening (local rollout design)

This alternative keeps the previous one-service pilot intact. It has no anonymous intake route, and a tablet does not sign into the staff console or pair for each service.

- A named Owner authorizes a dedicated tablet and receives a single 90-day device secret. Supply it directly to the approved provisioning service's secure handoff. Android managed configuration can use the `gate_device_token` app property. A later one-time enrollment QR/link may exchange a short-lived enrollment grant for the same tablet credential; do not put the long-lived token in a QR, URL, email, source, or shared APK.
- Named Owner or Registrar: open the service register, then select **Entrance check-in → Open entrance check-in**. Only one service window can be active. No tablet-side prompt is needed after provisioning. Closing, cancelling or stopping the service invalidates that window, but retains the tablet authorization for staff to open a later service.
- Both `GET /api/church-gate/current` and `POST /api/church-gate/managed-arrivals` require the active device Bearer secret. The status contains only an active flag and opaque service/window IDs. Use the same UUID, service ID and window ID on a retry. The API rejects a stale submission, including after closing and reopening the same service, instead of moving it to a different register.
- Entries are self-reported even from a recognized tablet. Staff can see them in the selected service. They do not mark members present or enter confirmed totals. The database stores names, phone last four only, a keyed duplicate identifier, reported type/headcount and time. Full submitted phone numbers are discarded by this route. Agree the retention period for names and rows before opening live collection; no automatic retention/deletion is configured here.
- If needed, set `PAI_CHURCH_GATE_MANAGED_ENABLED=false` to stop managed admission endpoints without changing the earlier paired workflow. The migration creates no active window and no device grants by default. Prevent unplanned future reactivation by also stopping the active service window and revoking lost devices.
- Verify before opening to attendees on a signed build, an enrolled device on both church Wi-Fi and cellular, and the matching hosted staging server. A normal unprovisioned phone must get no status or submission access. Confirm that delayed retries after changing windows are rejected and that revoking the device prevents both actions. The one-time device enrollment method is a separate rollout decision.

## First-open approval for church-owned tablets

This is the preferred dedicated-device flow. No scan, identifier entry, staff username, or password is needed on the tablet.

1. The app generates a local, random installation credential and sends it as an HTTPS bearer to `POST /api/church-gate/enroll`. A request contains no hardware serial, user contact, account or service information. The app shows its short reference while waiting. The reference is **not** an access code.
2. The named Site Owner opens **Church Management → Attendance → Pending devices**. Match the tablet's displayed reference with the queue and approve only a tablet the church controls. The queue refreshes while open. An expired or declined request cannot be approved. The registrar's session controls do not allow device approvals.
3. The app polls `GET /api/church-gate/enrollment` using the original installation credential. Only an approved installation can call `POST /api/church-gate/enrollment/claim` and receive the separately derived managed-device credential. A duplicate claim returns the same credential, not another grant. An unclaimed approval and the initial request each expire after 15 minutes. No app secrets should enter telemetry, backups, URLs, or the staff interface. Disable the app's transfer/backup of enrollment state to avoid cloning device identity.
4. The Owner can revoke the tablet from the same page. Revocation blocks service status, arrivals, and any device reclaim. A revoked or declined device is not automatically re-enrolled. Unclaimed, terminal request rows older than 30 days are purged when the server receives a new request; active device authorizations and attendance data are unaffected.

Do not start accepting real attendance until a signed physical tablet and a named Owner have completed this flow on the hosted environment.

### Update the kiosk welcome screen

A named Owner can edit **Church Management → Attendance → Kiosk display settings**. The welcome title, message, and optional notice are plain text (up to 60, 160, and 100 UTF-16 units, respectively). Blank title or message keeps the app's built-in copy, and a blank notice hides it. Use no names, contact details, secrets, or links. The app receives the copy on its next authenticated status check. This setting does not open the gate, change device permissions, render HTML or remotely change software, enrollment, offline, or submission behavior.
### Optional household counts

A managed tablet can send an optional `breakdown` with four non-negative integers: `adult_men`, `adult_women`, `children`, and `unspecified`. Counts must add to the reported party size (at most 20). Omit the breakdown when a group does not provide it; older app submissions and stored rows then count everyone as “Not specified.” The staff-only service view shows counts per arrival and totals across all reported arrivals. These self-reported totals do not modify confirmed individual attendance. Never enter a child's name, age, or contact information for the optional headcount.
