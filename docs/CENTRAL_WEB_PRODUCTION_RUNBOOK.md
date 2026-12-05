# Central Web production release

## Approval prerequisites

- Record the exact release candidate, passing CI runs and hosted UAT evidence for commercial availability, registration and TAC, workspace provisioning, session security and authenticated checkout denial. ToyyibPay settlement belongs to Step 4.
- Verify the previous production deployment `dpl_CwDL2uGhJAjwTdmTjHSAmd89KRT1` (commit `25269437a4f57478fd118de8bbbc3e6ffe9dd757`) is still the intended rollback target. Recheck the active production deployment immediately before cutover.
- Review production schema prerequisites. The production payments and login-session tables are present. The workspace provisioning RPC and profile immutability trigger were absent in the preflight. Review the corresponding Central SQL proposals against production data and grants and verify an approved production provisioning path. Apply `202612020001_myops_profile_immutability.sql` before `202612020002_myops_customer_workspace.sql`. Both are additive schema changes with no customer-row backfill. Confirm column types, existing profile write grants, and the expected service-role RPC grant before migration. Enable `MYOPS_ENABLE_PRODUCTION_WORKSPACE_PROVISIONING=true` only after migration verification and owner approval. The flagged handler fails closed on provisioning conflicts and unavailable profiles.
- Keep `MYOPS_ENABLE_COMMERCIAL_CHECKOUT` unset for Step 1. Preserve the existing gateway credentials and historical payment reconciliation.
- Keep the commercial app allowlist empty until individual Web releases are certified. Preserve existing product, subscription, entitlement and payment rows. Keep sandbox gateway credentials on Preview and live credentials on production. Confirm environment scope by variable names and metadata.
- Obtain explicit owner approval before applying production migrations or promoting a deployment.

## Cutover and smoke checks

1. Record the active deployment, approved schema changes, database recovery point and effective environment scopes. Apply only approved, backward-compatible migrations in dependency order and verify definitions and grants.
2. Deploy the approved commit to the existing Central project. Confirm the verified `www.myops.com.my` domain resolves to the intended deployment.
3. Check the landing page and sign-in flow, all unreleased app cards, account and entitlement readback, and global logout with approved test accounts. Confirm unavailable launch and checkout requests are denied without creating a ticket, app session or payment. Check runtime logs for unexpected errors.
4. Record deployment ID, commit SHA, smoke results and go/no-go decision. Start OpsFinance Web only after Central Web is verified live.

## Rollback

If a mandatory smoke check fails, stop cutover and restore the recorded prior production deployment. Verify domain routing, login, account and entitlement readback, and checkout restrictions again. Preserve payment and entitlement history. Keep the new migration objects in place if the prior deployment remains compatible. If schema recovery is required, stop affected writes and use an approved corrective migration or validate point-in-time recovery in a separate environment before any restore. Reconcile payments and entitlement records against the gateway before resuming service.

## Master execution tracker

| Step | Scope | Status |
| --- | --- | --- |
| 1 | Central technical Web release at www.myops.com.my with paid checkout disabled | OPEN. Technical readiness baseline 2/7. Hosted registration, workspace provisioning, session security, commercial restrictions, and approved production verification remain. |
| 2 | Certify Web apps individually: OpsFinance, OpsPS, OpsHR, OpsRental, OpsFlow | Queued after Central Web verification. Preserve each app's evidence and prepare release candidates with commercial access restricted. |
| 3 | Android and iOS from MYOPSMobile PR #13 | Deferred. Preserve implementation and CI evidence. |
| 4 | ToyyibPay sandbox, subscriptions, integrated UAT, approval and commercial launch | Deferred until Steps 1–3 complete. Preserve Customer C for sandbox UAT. |

Phase 1 remains locked for all six components. Step 1 technical release and Step 4 commercial activation require separate owner approvals.
