import assert from 'node:assert/strict'
import { prisma } from '../src/lib/db/prisma'
import { syncCustomerAccess } from '../src/modules/customers/access.server'

const suffix = crypto.randomUUID()
const keyId = 'quota-test-' + suffix
const rawKey = 'fixture-' + suffix
const userId = 'quota-user-' + suffix
const originalFetch = globalThis.fetch
const base = process.env.NINEROUTER_BASE_URL
const password = process.env.NINEROUTER_ADMIN_PASSWORD
process.env.NINEROUTER_BASE_URL = 'https://quota.test'
process.env.NINEROUTER_ADMIN_PASSWORD = 'test-only'
let active = true,
  all = 99,
  monthly = 1,
  failWrite = false,
  changes = 0
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input))
  assert.equal(url.origin, 'https://quota.test')
  if (url.pathname === '/api/auth/login')
    return Response.json({}, { headers: { 'set-cookie': 'session=test' } })
  if (url.pathname === '/api/keys')
    return Response.json({
      keys: [{ id: keyId, key: rawKey, name: 'Fixture', isActive: active }],
    })
  if (url.pathname === '/api/usage/stats')
    return Response.json({
      byApiKey: {
        [rawKey + '|demo|provider']: {
          requests: 1,
          promptTokens:
            url.searchParams.get('period') === 'all' ? all : monthly,
          completionTokens: 0,
          rawModel: 'demo',
          provider: 'provider',
        },
      },
    })
  if (url.pathname === '/api/keys/' + keyId && init?.method === 'PUT') {
    changes++
    if (failWrite) return Response.json({}, { status: 503 })
    active = JSON.parse(String(init.body)).isActive
    return Response.json({})
  }
  throw Error('Unexpected test request')
}
try {
  await prisma.apiKeyQuota.create({
    data: { routerKeyId: keyId, tokenLimit: 100n },
  })
  await syncCustomerAccess()
  assert.equal(active, true)
  all = 100
  failWrite = true
  await syncCustomerAccess()
  assert.equal(active, true)
  assert.equal(
    (
      await prisma.apiKeyQuota.findUniqueOrThrow({
        where: { routerKeyId: keyId },
      })
    ).isBlocked,
    true,
  )
  failWrite = false
  await syncCustomerAccess()
  assert.equal(active, false)
  all = 0 // Historical usage disappearing must not give the key a fresh allowance.
  await syncCustomerAccess()
  assert.equal(active, false)
  await prisma.apiKeyQuota.update({
    where: { routerKeyId: keyId },
    data: { tokenLimit: 200n },
  })
  await syncCustomerAccess()
  assert.equal(active, true)
  active = false // External disable must remain disabled even after changing a limit.
  const before = changes
  await syncCustomerAccess()
  assert.equal(active, false)
  assert.equal(changes, before)
  active = true
  await prisma.user.create({
    data: {
      id: userId,
      name: 'Quota fixture',
      email: userId + '@tokenmaxxing.invalid',
      routerKeyId: keyId,
      tokenQuota: 5,
    },
  })
  monthly = 5
  await syncCustomerAccess()
  assert.equal(active, false)
  await prisma.apiKeyQuota.update({
    where: { routerKeyId: keyId },
    data: { tokenLimit: null },
  })
  await syncCustomerAccess()
  assert.equal(active, false) // Removing a lifetime limit must not bypass a monthly limit.
  monthly = 1
  await syncCustomerAccess()
  assert.equal(active, true)
  await prisma.apiKeyQuota.update({
    where: { routerKeyId: keyId },
    data: { tokenLimit: 100n },
  })
  await syncCustomerAccess()
  assert.equal(active, false) // Lifetime usage still applies when attached to a customer.
  console.log(
    'PASS: standalone and customer limits, retry, history rollback, raised/unlimited limits, monthly coexistence, external-disable preservation',
  )
} finally {
  globalThis.fetch = originalFetch
  if (base === undefined) delete process.env.NINEROUTER_BASE_URL
  else process.env.NINEROUTER_BASE_URL = base
  if (password === undefined) delete process.env.NINEROUTER_ADMIN_PASSWORD
  else process.env.NINEROUTER_ADMIN_PASSWORD = password
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { targetId: userId },
        { details: { path: ['keyId'], equals: keyId } },
      ],
    },
  })
  await prisma.user.deleteMany({ where: { id: userId } })
  await prisma.apiKeyQuota.deleteMany({ where: { routerKeyId: keyId } })
  await prisma.$disconnect()
}
