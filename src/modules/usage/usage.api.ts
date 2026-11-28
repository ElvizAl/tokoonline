import { createServerFn } from '@tanstack/react-start'
import {
  getRequestHeaders,
  setResponseHeader,
} from '@tanstack/react-start/server'
import { z } from 'zod'
import { auth } from '#/lib/auth/auth'
import { prisma } from '#/lib/db/prisma'
import { fetchRouterUsagePeriods } from './usage.server'
import { periodSchema, quotaSummary } from './usage.options'

export const getUsageServerFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z.object({ period: periodSchema.default('all') }).parse(input ?? {}),
  )
  .handler(async ({ data: options }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const session = await auth.api.getSession({ headers: getRequestHeaders() })
    if (!session) throw new Error('UNAUTHORIZED')
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        role: true,
        routerKeyId: true,
        tokenQuota: true,
        isActive: true,
      },
    })
    if (!user?.isActive) throw new Error('UNAUTHORIZED')
    const isAdmin = user.role === 'ADMIN'
    if (!isAdmin && !user.routerKeyId)
      return {
        status: 'unlinked' as const,
        data: null,
        quota: null,
        totalQuota: null,
        message: 'Hubungi admin untuk menghubungkan API key pelanggan.',
      }
    try {
      const key = isAdmin ? undefined : (user.routerKeyId ?? undefined)
      const [periods, savedTotal] = await Promise.all([
        fetchRouterUsagePeriods(
          key,
          isAdmin ? [options.period] : [options.period, '30d'],
          key ? 'all' : undefined,
        ),
        key
          ? prisma.apiKeyQuota
              .findUnique({
                where: { routerKeyId: key },
                select: { tokenLimit: true, usedTokens: true },
              })
              .then(
                (quota) => ({ quota }),
                () => null,
              )
          : null,
      ])
      const data = periods.get(options.period)!
      const monthly = isAdmin ? null : periods.get('30d')!
      const lifetime = key ? periods.get('all') : null

      return {
        status: 'connected' as const,
        data,
        quota: monthly ? quotaSummary(user.tokenQuota, monthly.total) : null,
        totalQuota:
          lifetime && savedTotal
            ? quotaSummary(
                savedTotal.quota?.tokenLimit == null
                  ? null
                  : Number(savedTotal.quota.tokenLimit),
                Math.max(
                  lifetime.total,
                  Number(savedTotal.quota?.usedTokens ?? 0n),
                ),
              )
            : null,
        message: isAdmin
          ? 'Ringkasan seluruh pelanggan · khusus admin'
          : 'Pemakaian API key milik akun kamu',
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'KEY_UNAVAILABLE') {
        return {
          status: 'unlinked' as const,
          data: null,
          quota: null,
          totalQuota: null,
          message:
            'API key akun ini sudah tidak tersedia di 9Router. Hubungi admin untuk menghubungkan key khusus yang baru.',
        }
      }
      return {
        status: 'error' as const,
        data: null,
        quota: null,
        totalQuota: null,
        message:
          'Tidak dapat mengambil usage 9Router. Periksa konfigurasi atau coba muat ulang.',
      }
    }
  })
