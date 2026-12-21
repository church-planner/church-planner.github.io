# Screening controls

Apply 20261225_screening_controls.sql after 20261224_screening_activity.sql. Deploy the matching client together with this migration. Older clients lose direct access to the screening table. Check the manager list after migration. The earliest current admin by created_at and then user_id is the initial manager. Other current administrators start as reviewers. New admins default to no access. Assign a second manager before removing the last one. Losing the last manager requires recovery by the database owner. This is intentional to avoid automatically elevating another account.

Only managers can change another admin's level. Managers may change the two-person rule before approval and outside pending approval. Reopen a completed decision or cancel the first approval before changing that rule. Removing consent, editing prerequisites, flagging for review or revoking the first reviewer's rights cancels pending approval. An approval belongs to an account. Use different accounts for different reviewers.

The private audit table is append-only for app users. Old history is copied in original order. Deleting a person removes the checklist and the link between the random case ID and person ID, but retains audit entries with admin IDs, emails and timestamps. This includes existing orphans at migration. Decide on retention with leadership before rollout. Database owners retain administrative powers.

Realtime uses the supabase_realtime publication and a token-only signal. Data is reloaded through the authorized functions on change, focus, and every minute while visible and open. Verify with two separate signed-in accounts after deployment.

## Local database test

From the repository root in an isolated checkout with Node 24, install @electric-sql/pglite@0.6.4 using npm install --no-save --package-lock=false --ignore-scripts. Run node supabase/tests/screening-local.mjs. The runner creates an in-memory fixture with simulated Supabase identity and membership helpers and exercises the migrations and screening_controls.sql. No cloud credentials are used. This test does not verify production schema drift, real email, or live WebSocket delivery.
