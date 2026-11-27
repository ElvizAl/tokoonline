import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { requireAdmin } from '#/lib/auth/admin.server'
import { prisma } from '#/lib/db/prisma'
import { fetchRouterKeys, routerClient } from '#/modules/usage/usage.server'
import { summarizeCustomerUsage } from '#/modules/usage/usage.schema'
import { syncCustomerAccess } from '#/modules/customers/access.server'
import { saveKeyQuotaSchema } from './key-quota.schema'

export const getKeyQuotasServerFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    setResponseHeader('Cache-Control', 'private, no-store')
    await requireAdmin()
    try {
      const [keys, quotas] = await Promise.all([
        fetchRouterKeys(),
        prisma.apiKeyQuota.findMany(),
      ])
      const request = await routerClient()
      let history: unknown
      try {
        history = await request('/api/usage/stats?period=all')
      } catch {
        /* Keep saved limits editable. */
      }
      return {
        keys: keys.map((key) => {
          const quota = quotas.find((row) => row.routerKeyId === key.id)
          let used: number | null = null
          try {
            used = summarizeCustomerUsage(history, key.key).total
          } catch {
            /* Never report missing usage as zero. */
          }
          return {
            id: key.id,
            name: key.name,
            isActive: key.isActive,
            tokenLimit:
              quota?.tokenLimit == null ? null : Number(quota.tokenLimit),
            used:
              used === null
                ? null
                : Math.max(used, Number(quota?.usedTokens ?? 0n)),
          }
        }),
        message: '',
      }
    } catch {
      return {
        keys: [],
        message:
          'Daftar batas API key belum tersedia. Periksa koneksi 9Router dan setup database.',
      }
    }
  },
)

export const saveKeyQuotaServerFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveKeyQuotaSchema.parse(input))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const actor = await requireAdmin()
    try {
      const keys = await fetchRouterKeys()
      if (!keys.some((key) => key.id === data.routerKeyId))
        return { success: false, message: 'API key sudah tidak tersedia.' }
      const tokenLimit =
        data.tokenLimit === null ? null : BigInt(data.tokenLimit)
      await prisma.$transaction(async (tx) => {
        await tx.apiKeyQuota.upsert({
          where: { routerKeyId: data.routerKeyId },
          create: { routerKeyId: data.routerKeyId, tokenLimit },
          update: { tokenLimit },
        })
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorEmail: actor.email,
            action: 'KEY_TOTAL_QUOTA_CHANGED',
            details: { keyId: data.routerKeyId, limit: data.tokenLimit },
          },
        })
      })
    } catch {
      return {
        success: false,
        message: 'Batas total gagal disimpan. Coba lagi.',
      }
    }
    try {
      const result = await syncCustomerAccess()
      return {
        success: true,
        message: result.failures
          ? 'Batas disimpan. Beberapa key belum tersinkron; sistem akan mencoba lagi.'
          : 'Batas total disimpan dan akses disinkronkan.',
      }
    } catch {
      return {
        success: true,
        message:
          'Batas disimpan. Sinkronisasi 9Router tertunda; sistem akan mencoba lagi.',
      }
    }
  })
