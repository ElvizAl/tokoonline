import { z } from 'zod'

export const tokenLimitSchema = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .nullable()
export const saveKeyQuotaSchema = z.object({
  routerKeyId: z.string().min(1).max(200),
  tokenLimit: tokenLimitSchema,
})

export function totalQuotaBlockReason(
  quota: { tokenLimit: bigint | null; usedTokens: bigint } | null,
) {
  return quota?.tokenLimit !== null &&
    quota?.tokenLimit !== undefined &&
    quota.usedTokens >= quota.tokenLimit
    ? 'Kuota total API key habis'
    : null
}
