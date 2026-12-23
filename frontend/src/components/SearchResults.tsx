import { useState } from 'react'
import type { SearchResult } from '../types'
import { IconChevronDown, IconChevronRight, IconSearch } from './icons'

interface SearchResultsProps {
  results?: SearchResult[] | null
  status?: 'searching' | 'failed'
  message?: string
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export default function SearchResults({ results, status, message }: SearchResultsProps) {
  const [open, setOpen] = useState(false)

  if (status === 'searching') {
    return (
      <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-1.5 text-[13px] text-gray-500">
        <IconSearch size={14} className="animate-pulse" />
        正在联网搜索…
      </div>
    )
  }

  if (status === 'failed') {
    return (
      <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-[13px] text-amber-700">
        <IconSearch size={14} />
        {message || '联网搜索暂不可用，已直接回答'}
      </div>
    )
  }

  if (!results || results.length === 0) return null

  return (
    <div className="mb-2 rounded-xl border border-gray-200 bg-gray-50/80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-[13px] text-gray-500 hover:text-gray-700"
      >
        {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <IconSearch size={14} />
        已搜索 {results.length} 个网页
      </button>
      {open && (
        <ol className="thin-scroll max-h-72 space-y-1.5 overflow-y-auto border-t border-gray-200/70 px-3 py-2">
          {results.map((r, i) => (
            <li key={`${r.url}-${i}`} className="text-[13px]">
              <a
                href={r.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-white"
              >
                <span className="mt-0.5 shrink-0 rounded bg-gray-200 px-1.5 text-[11px] text-gray-600">
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-gray-700">{r.title}</span>
                  <span className="block truncate text-[12px] text-gray-400">{hostOf(r.url)}</span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
