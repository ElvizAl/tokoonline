# Customer access operations

## Lifetime limits per API key

In Admin → Customers, enter **Batas total token** when creating a key, or edit existing keys under **Batas total API key**. This counts input + output across all models using 9Router's `all` usage period, including historical usage before the limit was configured. Empty means unlimited; zero blocks the key. Both standalone keys and customer-linked keys are enforced. Raising/removing this limit only restores keys disabled by this application, and customer inactivity, expiry and 30-day limits still apply.

The continuously running server checks every 30 seconds; this is polling enforcement, so in-flight requests and remote failures can exceed the limit. Keep 9Router usage history intact: the stored highest observed usage prevents exhausted keys being restored after history decreases, but is not a replacement for the upstream usage ledger. This limit does not reset monthly.

For an existing database without a Prisma migration baseline, apply the additive table setup once:

```sh
bunx --no-install prisma db execute --file prisma/migrations/202611280001_api_key_quota/migration.sql
bun run db:generate
```

`bun scripts/test-key-quota.ts` verifies standalone/customer enforcement, retries, preserved usage, raising/removing limits, and external-disable preservation. It uses temporary database fixtures and mocks all 9Router calls; no real router keys are modified.

Admin and customer dashboards include a GPT-6 Sol quota tracker. It reads the session (5-hour) and weekly windows reported by each active Codex connection in 9Router, polls every minute, and displays provider reset timestamps in Fiji time. These are shared provider-account quotas, not per-customer or per-model token allowances. Missing windows remain unavailable, and a passed reset timestamp does not clear the displayed usage until the provider reports new data. An active authenticated account is required; customer responses use generic account labels and omit provider account names and IDs. Admins retain the original account labels.

Tokenmaxxing runs access reconciliation on server startup and every 30 seconds through `server/plugins/access.ts`. Run the Node/Bun Nitro server continuously for automatic enforcement. A sleeping/serverless process cannot guarantee these checks. Restart the application after updating it.

- Disabling a customer revokes portal sessions immediately and queues the associated 9Router key for deactivation.
- Expired plans and exhausted rolling 30-day input + output quotas deactivate the key at the next successful synchronization. Existing requests and polling latency can exceed a quota.
- Only keys disabled by Tokenmaxxing are automatically restored after renewal, quota increase, or rolling usage falling below the quota. Externally disabled keys remain disabled.
- Package presets set a name, expiry and rolling 30-day quota; they do not reset historical key usage or implement billing.
- Remote failures are retried each cycle. Admins can use “Sinkronkan key sekarang” in customer details.
- Use `TOKENMAXXING_DISABLE_ACCESS_SYNC=true` only for isolated startup tests. This disables the background reconciler, not explicit admin synchronization actions.
- Production requires the existing database and 9Router environment variables; never expose the 9Router dashboard password to clients.

Audit records start with this implementation; prior actions are not backfilled. Passwords and raw API keys are not included in audit logs.

Admins can create a 9Router API key from the Customers page by entering a key name. The new key is selected automatically in the customer creation form and is also available for linking to an existing customer. Copy the key before leaving the page; the creation result is kept only in component memory. Creation requires an active admin session. If creation cannot be confirmed, reload the key list before retrying, since a timed-out upstream request may already have created the key.

## Checks

`bun test src/modules/usage src/modules/customers/access-policy.test.ts`

`bun scripts/test-customer-access.ts` tests quota block/restore, manual-key preservation, expiry, customer login, password changes, reset/session revocation, disabled login and audit. It uses a temporary database customer, mocks all router HTTP calls, and deletes the fixture and its logs afterward. It never modifies real router keys.
