import { prisma } from '#/lib/db/prisma'
import { routerClient, parseRouterKeys } from '#/modules/usage/usage.server'
import { summarizeCustomerUsage } from '#/modules/usage/usage.schema'
import { accessBlockReason } from './access-policy'
import { totalQuotaBlockReason } from '#/modules/api-access/key-quota.schema'

let running: Promise<{ failures: number }> | undefined
export function syncCustomerAccess() {
  if (running) return running
  running = synchronize().finally(() => {
    running = undefined
  })
  return running
}
async function synchronize() {
  const customers = await prisma.user.findMany({
    where: { role: 'USER', routerKeyId: { not: null } },
  })
  const quotas = await prisma.apiKeyQuota.findMany()
  if (!customers.length && !quotas.length) return { failures: 0 }
  const request = await routerClient()
  const keys = parseRouterKeys(await request('/api/keys'))
  const history = await request('/api/usage/stats?period=30d')
  if (quotas.length) {
    const lifetime = await request('/api/usage/stats?period=all')
    for (const quota of quotas) {
      const key = keys.find((candidate) => candidate.id === quota.routerKeyId)
      if (!key) continue
      const usedTokens = BigInt(summarizeCustomerUsage(lifetime, key.key).total)
      // A shorter/reset upstream history must not restore an exhausted key.
      await prisma.apiKeyQuota.updateMany({
        where: { routerKeyId: key.id, usedTokens: { lt: usedTokens } },
        data: { usedTokens },
      })
    }
  }
  let failures = 0
  for (const customer of customers) {
    const key = keys.find((candidate) => candidate.id === customer.routerKeyId)
    if (!key) {
      failures++
      continue
    }
    try {
      await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{ locked: boolean }>
        >`SELECT pg_try_advisory_xact_lock(hashtext(${customer.id})) AS locked`
        if (!locked[0]?.locked) return
        const current = await tx.user.findUniqueOrThrow({
          where: { id: customer.id },
        })
        if (current.routerKeyId !== key.id) return
        const used = summarizeCustomerUsage(history, key.key).total
        const quota = await tx.apiKeyQuota.findUnique({
          where: { routerKeyId: key.id },
        })
        const reason =
          totalQuotaBlockReason(quota) || accessBlockReason(current, used)
        if (reason && key.isActive && !current.blockedRouterKeyId) {
          // Persist ownership before the upstream call; a failed call is retried next cycle.
          await tx.user.update({
            where: { id: current.id },
            data: { blockedRouterKeyId: key.id },
          })
        }
      })
      const current = await prisma.user.findUniqueOrThrow({
        where: { id: customer.id },
      })
      const quota = await prisma.apiKeyQuota.findUnique({
        where: { routerKeyId: key.id },
      })
      if (
        current.routerKeyId !== key.id ||
        (current.blockedRouterKeyId !== key.id && !quota?.isBlocked)
      )
        continue
      const reason =
        totalQuotaBlockReason(quota) ||
        accessBlockReason(
          current,
          summarizeCustomerUsage(history, key.key).total,
        )
      const active = !reason
      if (key.isActive !== active) {
        await request(`/api/keys/${encodeURIComponent(key.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ isActive: active }),
        })
        await prisma.auditLog.create({
          data: {
            actorId: 'system',
            actorEmail: 'system',
            targetId: current.id,
            action: active ? 'KEY_ENABLED' : 'KEY_BLOCKED',
            details: { reason: reason ?? 'Batas akses telah dipulihkan' },
          },
        })
      }
      if (active) {
        await prisma.user.updateMany({
          where: {
            id: current.id,
            routerKeyId: key.id,
            blockedRouterKeyId: key.id,
          },
          data: { blockedRouterKeyId: null },
        })
        await prisma.apiKeyQuota.updateMany({
          where: { routerKeyId: key.id },
          data: { isBlocked: false },
        })
      }
    } catch {
      failures++
    }
  }
  // Standalone keys also enforce their lifetime limit before they have an owner.
  for (const saved of quotas) {
    const key = keys.find((candidate) => candidate.id === saved.routerKeyId)
    if (!key) {
      failures++
      continue
    }
    try {
      const owner = await prisma.user.findUnique({
        where: { routerKeyId: key.id },
      })
      if (owner) continue
      let quota = await prisma.apiKeyQuota.findUniqueOrThrow({
        where: { routerKeyId: key.id },
      })
      const reason = totalQuotaBlockReason(quota)
      if (reason && key.isActive && !quota.isBlocked) {
        quota = await prisma.apiKeyQuota.update({
          where: { routerKeyId: key.id },
          data: { isBlocked: true },
        })
      }
      if (!quota.isBlocked) continue // Preserve keys disabled outside this app.
      const active = !reason
      if (key.isActive !== active) {
        await request(`/api/keys/${encodeURIComponent(key.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ isActive: active }),
        })
        await prisma.auditLog.create({
          data: {
            actorId: 'system',
            actorEmail: 'system',
            action: active ? 'KEY_ENABLED' : 'KEY_BLOCKED',
            details: {
              keyId: key.id,
              reason: reason ?? 'Batas total API key dipulihkan',
            },
          },
        })
      }
      if (active)
        await prisma.apiKeyQuota.update({
          where: { routerKeyId: key.id },
          data: { isBlocked: false },
        })
    } catch {
      failures++
    }
  }
  return { failures }
}
