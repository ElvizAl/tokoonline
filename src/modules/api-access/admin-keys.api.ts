import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { z } from 'zod'
import { requireAdmin } from '#/lib/auth/admin.server'
import { prisma } from '#/lib/db/prisma'
import { createRouterKey, routerClient } from '#/modules/usage/usage.server'
import { tokenLimitSchema } from './key-quota.schema'
import { syncCustomerAccess } from '#/modules/customers/access.server'

export const createApiKeyServerFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(1).max(100),
        tokenLimit: tokenLimitSchema.optional().default(null),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const actor = await requireAdmin()
    let key: Awaited<ReturnType<typeof createRouterKey>>
    try {
      // Verify quota storage before creating a key that needs enforcement.
      if (data.tokenLimit !== null) await prisma.apiKeyQuota.count()
      key = await createRouterKey(data.name)
    } catch {
      return {
        success: false as const,
        key: null,
        message:
          'Pembuatan API key belum dapat dikonfirmasi. Muat ulang daftar key sebelum mencoba lagi.',
      }
    }
    // The remote key already exists. An audit failure must not invite a duplicate.
    let message = 'API key berhasil dibuat. Key sudah tersedia untuk pelanggan.'
    if (data.tokenLimit !== null) {
      try {
        await prisma.apiKeyQuota.create({
          data: { routerKeyId: key.id, tokenLimit: BigInt(data.tokenLimit) },
        })
      } catch {
        try {
          const request = await routerClient()
          await request(`/api/keys/${encodeURIComponent(key.id)}`, {
            method: 'PUT',
            body: JSON.stringify({ isActive: false }),
          })
          return {
            success: false as const,
            key: null,
            message:
              'Key dibuat tetapi batas gagal disimpan. Key sudah dinonaktifkan; atur batasnya lewat daftar key.',
          }
        } catch {
          return {
            success: false as const,
            key: null,
            message:
              'Key dibuat tetapi batas dan penonaktifan gagal. Segera nonaktifkan key melalui 9Router sebelum digunakan.',
          }
        }
      }
      try {
        const result = await syncCustomerAccess()
        message = result.failures
          ? 'Key dan batas dibuat. Sinkronisasi beberapa key tertunda.'
          : 'API key dan batas total berhasil dibuat.'
      } catch {
        message =
          'Key dan batas dibuat. Sinkronisasi tertunda; sistem akan mencoba lagi.'
      }
    }
    try {
      await prisma.auditLog.create({
        data: {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'API_KEY_CREATED',
          details: { keyId: key.id, keyName: key.name, limit: data.tokenLimit },
        },
      })
    } catch {
      message =
        'API key berhasil dibuat, tetapi riwayat aktivitas gagal dicatat.'
    }
    return { success: true as const, key, message }
  })
