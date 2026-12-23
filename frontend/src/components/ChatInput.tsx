import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useChatStore } from '../stores/chatStore'
import { MODEL_DESCRIPTIONS, MODEL_LABELS, type LogicalModel } from '../types'
import { IconBrain, IconChevronDown, IconSearch, IconSend, IconStop } from './icons'

const MODEL_OPTIONS: LogicalModel[] = ['flash', 'v4-pro']

export default function ChatInput() {
  const [value, setValue] = useState('')
  const streaming = useChatStore((s) => s.streaming)
  const loading = useChatStore((s) => s.loadingConversation)
  const send = useChatStore((s) => s.send)
  const stop = useChatStore((s) => s.stop)

  const model = useChatStore((s) => s.model)
  const setModel = useChatStore((s) => s.setModel)
  const thinking = useChatStore((s) => s.thinking)
  const search = useChatStore((s) => s.search)
  const toggleThinking = useChatStore((s) => s.toggleThinking)
  const toggleSearch = useChatStore((s) => s.toggleSearch)

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [menuOpen])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [value])

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  const submit = () => {
    const text = value.trim()
    if (!text || streaming) return
    setValue('')
    void send(text)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className="shrink-0 px-4 pb-4 md:px-6">
      <div className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm transition focus-within:border-brand/50 focus-within:shadow-md">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            disabled={loading}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="给 DeepSeek 发送消息（Enter 发送，Shift+Enter 换行）"
            className="thin-scroll block max-h-[200px] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-relaxed outline-none placeholder:text-gray-400 disabled:opacity-50"
          />

          {/* 输入框底部工具栏：模型切换 + 深度思考 + 联网搜索 + 发送/停止 */}
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5">
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="切换模型"
                className="flex items-center gap-1 rounded-full border border-gray-200 px-3 py-1.5 text-[13px] font-medium text-gray-700 transition hover:bg-gray-50"
              >
                {MODEL_LABELS[model]}
                <IconChevronDown
                  size={14}
                  className={`text-gray-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {menuOpen && (
                <div className="animate-fade-in absolute bottom-full left-0 z-40 mb-1.5 w-64 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg">
                  {MODEL_OPTIONS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModel(m)
                        setMenuOpen(false)
                      }}
                      className={`flex w-full flex-col rounded-lg px-3 py-2 text-left transition ${
                        m === model ? 'bg-brand-soft' : 'hover:bg-gray-50'
                      }`}
                    >
                      <span
                        className={`text-sm font-medium ${
                          m === model ? 'text-brand' : 'text-gray-800'
                        }`}
                      >
                        {MODEL_LABELS[m]}
                      </span>
                      <span className="text-xs text-gray-500">{MODEL_DESCRIPTIONS[m]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleThinking}
              title="开启后模型会先进行深度思考再作答"
              aria-pressed={thinking}
              className={`flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] transition ${
                thinking
                  ? 'border-brand/40 bg-brand-soft font-medium text-brand'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              <IconBrain size={14} />
              深度思考
            </button>

            <button
              type="button"
              onClick={toggleSearch}
              title="开启后模型会先联网搜索再作答"
              aria-pressed={search}
              className={`flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] transition ${
                search
                  ? 'border-brand/40 bg-brand-soft font-medium text-brand'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              <IconSearch size={14} />
              联网搜索
            </button>

            <div className="ml-auto">
              {streaming ? (
                <button
                  type="button"
                  onClick={stop}
                  title="停止生成"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-800 text-white transition hover:bg-gray-700"
                >
                  <IconStop size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submit}
                  disabled={!value.trim() || loading}
                  title="发送"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400"
                >
                  <IconSend size={18} />
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="mt-2 text-center text-[11px] text-gray-400">内容由 AI 生成，请仔细甄别</p>
      </div>
    </div>
  )
}
