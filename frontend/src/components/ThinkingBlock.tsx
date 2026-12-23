import { useEffect, useState } from 'react'
import { IconChevronDown, IconChevronRight } from './icons'

interface ThinkingBlockProps {
  content: string
  streaming: boolean
  hasAnswer: boolean
}

export default function ThinkingBlock({ content, streaming, hasAnswer }: ThinkingBlockProps) {
  const isThinking = streaming && !hasAnswer
  const [open, setOpen] = useState(isThinking)

  useEffect(() => {
    if (hasAnswer) setOpen(false)
    else if (streaming) setOpen(true)
  }, [hasAnswer, streaming])

  const label = isThinking ? '正在深度思考…' : '已深度思考'

  return (
    <div className="mb-2 rounded-xl border border-gray-200 bg-gray-50/80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-[13px] text-gray-500 hover:text-gray-700"
      >
        {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <span className={isThinking ? 'font-medium text-brand' : ''}>{label}</span>
        {isThinking && <span className="dot-blink">•••</span>}
      </button>
      {open && (
        <div className="thin-scroll max-h-72 overflow-y-auto border-t border-gray-200/70 px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-gray-500">
          {content || '…'}
        </div>
      )}
    </div>
  )
}
