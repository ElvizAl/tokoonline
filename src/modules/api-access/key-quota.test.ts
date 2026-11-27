import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saveKeyQuotaSchema, totalQuotaBlockReason } from './key-quota.schema'

test('lifetime limit supports zero, unlimited, large token limits and rejects invalid input', () => {
  for (const tokenLimit of [0, null, 5_000_000_000]) {
    assert.equal(
      saveKeyQuotaSchema.parse({ routerKeyId: 'key', tokenLimit }).tokenLimit,
      tokenLimit,
    )
  }
  for (const tokenLimit of [
    -1,
    1.5,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '100',
  ]) {
    assert.equal(
      saveKeyQuotaSchema.safeParse({ routerKeyId: 'key', tokenLimit }).success,
      false,
    )
  }
  assert.equal(totalQuotaBlockReason(null), null)
  assert.equal(
    totalQuotaBlockReason({ tokenLimit: null, usedTokens: 999999n }),
    null,
  )
  assert.equal(
    totalQuotaBlockReason({ tokenLimit: 100n, usedTokens: 99n }),
    null,
  )
  assert.equal(
    totalQuotaBlockReason({ tokenLimit: 100n, usedTokens: 100n }),
    'Kuota total API key habis',
  )
  assert.equal(
    totalQuotaBlockReason({ tokenLimit: 0n, usedTokens: 0n }),
    'Kuota total API key habis',
  )
})
