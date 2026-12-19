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
