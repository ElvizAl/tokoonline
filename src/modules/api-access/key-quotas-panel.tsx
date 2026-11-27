import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { getKeyQuotasServerFn, saveKeyQuotaServerFn } from './key-quota.api'

type KeyQuota = Awaited<ReturnType<typeof getKeyQuotasServerFn>>['keys'][number]

export function KeyQuotasPanel({ version }: { version: number }) {
  const [result, setResult] = useState<{
    keys: KeyQuota[]
    message: string
  } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [pending, setPending] = useState(true)
  useEffect(() => {
    let cancelled = false
    setPending(true)
    void getKeyQuotasServerFn()
      .then((data) => {
        if (!cancelled) setResult(data)
      })
      .catch(() => {
        if (!cancelled)
          setResult({ keys: [], message: 'Daftar batas key gagal dimuat.' })
      })
      .finally(() => {
        if (!cancelled) setPending(false)
      })
    return () => {
      cancelled = true
    }
  }, [version, refresh])
  return (
    <section className="mb-6 rounded-2xl border border-[#e1e7e3] bg-white p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Batas total API key</h2>
        <button
          type="button"
          disabled={pending}
          onClick={() => setRefresh((value) => value + 1)}
          className="cursor-pointer text-xs text-[#27583f] disabled:opacity-50"
        >
          {pending ? 'Memuat…' : 'Muat ulang'}
        </button>
      </div>
      <p className="mt-2 text-xs leading-5 text-[#7a8980]">
        Total token input + output sejak key digunakan, termasuk penggunaan
        sebelum batas dipasang. Kosong berarti tanpa batas. Kuota 30 hari dan
        masa aktif pelanggan tetap berlaku.
      </p>
      <p role="status" className="mt-3 text-sm">
        {result?.message}
      </p>
      <div className="divide-y divide-[#edf0ed]">
        {result?.keys.map((key) => (
          <KeyQuotaRow key={`${key.id}:${key.tokenLimit}`} item={key} />
        ))}
      </div>
      {!pending && result?.keys.length === 0 && !result.message && (
        <p className="mt-4 text-sm text-[#7a8980]">Belum ada API key.</p>
      )}
    </section>
  )
}

function KeyQuotaRow({ item }: { item: KeyQuota }) {
  const [limit, setLimit] = useState(
    item.tokenLimit === null ? '' : String(item.tokenLimit),
  )
  const [pending, setPending] = useState(false)
  const [savedLimit, setSavedLimit] = useState(item.tokenLimit)
  const [message, setMessage] = useState('')
  const format = (value: number) => new Intl.NumberFormat('id-ID').format(value)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setMessage('')
    try {
      const result = await saveKeyQuotaServerFn({
        data: {
          routerKeyId: item.id,
          tokenLimit: limit === '' ? null : Number(limit),
        },
      })
      setMessage(result.message)
      if (result.success) setSavedLimit(limit === '' ? null : Number(limit))
    } catch {
      setMessage('Batas gagal disimpan. Periksa isian dan coba lagi.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="py-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-medium">
            {item.name || 'Key tanpa nama'}
          </h3>
          <p className="mt-1 text-xs text-[#7a8980]">
            {item.isActive ? 'Aktif' : 'Nonaktif'} · Terpakai:{' '}
            {item.used === null
              ? 'Belum tersedia'
              : `${format(item.used)} token`}
          </p>
          <p className="mt-1 text-xs text-[#7a8980]">
            Batas tersimpan:{' '}
            {savedLimit === null
              ? 'Tanpa batas'
              : `${format(savedLimit)} token`}
          </p>
        </div>
        <form onSubmit={save} className="flex flex-wrap items-center gap-2">
          <input
            aria-label={`Batas total token untuk ${item.name}`}
            type="number"
            min={0}
            max={Number.MAX_SAFE_INTEGER}
            step={1}
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
            placeholder="Tanpa batas"
            disabled={pending}
            className="h-10 w-44 rounded-lg border border-[#dce4de] px-3 text-sm"
          />
          <button
            disabled={pending}
            className="cursor-pointer rounded-lg bg-[#27583f] px-4 py-2 text-xs text-white disabled:opacity-50"
          >
            {pending ? 'Menyimpan…' : 'Simpan batas'}
          </button>
        </form>
      </div>
      <p role="status" className="mt-2 text-xs">
        {message}
      </p>
    </div>
  )
}
