import type { quotaSummary } from './usage.options'

export function QuotaCard({
  quota,
  period = 'monthly',
}: {
  quota: ReturnType<typeof quotaSummary> | null
  period?: 'monthly' | 'lifetime'
}) {
  const format = (value: number) => new Intl.NumberFormat('id-ID').format(value)
  const title =
    period === 'lifetime'
      ? 'Batas total token API key'
      : 'Kuota token · 30 hari berjalan'
  return (
    <section className="mt-6 rounded-2xl border border-[#e1e7e3] bg-white p-6">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-2 text-xs leading-5 text-[#7a8980]">
        {period === 'lifetime'
          ? 'Total input + output sepanjang pemakaian key. Batas ini tidak reset bulanan.'
          : 'Input + output selama 30 hari. Key diblokir saat kuota habis, dengan pemeriksaan setiap 30 detik selama server aktif. Request berjalan dapat melewati batas.'}
      </p>
      {quota ? (
        <>
          <p className="mt-4 text-sm">
            Terpakai: <strong>{format(quota.used)} token</strong> · Batas:{' '}
            {quota.limit === null
              ? 'tanpa batas'
              : `${format(quota.limit)} token`}
          </p>
          {quota.limit !== null && (
            <>
              <progress
                aria-label={title}
                value={quota.exceeded ? quota.limit || 1 : quota.used}
                max={quota.limit || 1}
                className="mt-4 h-2 w-full accent-[#27583f]"
              />
              <p
                className={`mt-2 text-sm ${quota.exceeded ? 'text-amber-700' : 'text-[#7a8980]'}`}
              >
                {quota.exceeded
                  ? 'Sisa 0 token. Kuota habis.'
                  : `Sisa ${format(quota.remaining ?? 0)} token`}
              </p>
            </>
          )}
        </>
      ) : (
        <p className="mt-4 text-sm text-[#7a8980]">
          Pemakaian kuota belum tersedia.
        </p>
      )}
    </section>
  )
}
