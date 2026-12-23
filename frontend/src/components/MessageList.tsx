import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useChatStore } from '../stores/chatStore'
import { IconArrowDown } from './icons'
import MessageItem from './MessageItem'

const SUGGESTIONS = [
  '用通俗的话解释一下量子纠缠',
  '帮我写一个 Python 快速排序并解释时间复杂度',
  '最近有哪些值得关注的科技新闻？',
]

export default function MessageList() {
  const messages = useChatStore((s) => s.messages)
  const streaming = useChatStore((s) => s.streaming)
  const loadingConversation = useChatStore((s) => s.loadingConversation)
  const send = useChatStore((s) => s.send)

  const containerRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const [showJump, setShowJump] = useState(false)

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = containerRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
    atBottomRef.current = true
    setShowJump(false)
  }, [])

  const onScroll = () => {
    const el = containerRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const atBottom = distance < 60
    atBottomRef.current = atBottom
    setShowJump(!atBottom)
  }

  // 新消息 / 流式内容更新时，如果用户在底部则自动跟随滚动
  useLayoutEffect(() => {
    if (atBottomRef.current) {
      const el = containerRef.current
      if (el) el.scrollTop = el.scrollHeight
    }
  }, [messages])

  useEffect(() => {
    // 会话加载完成时回到顶部
    if (!loadingConversation && messages.length > 0) {
      atBottomRef.current = true
    }
  }, [loadingConversation, messages.length])

  const isEmpty = messages.length === 0 && !loadingConversation

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={containerRef}
        onScroll={onScroll}
        className="thin-scroll h-full overflow-y-auto px-4 md:px-6"
      >
        {loadingConversation && (
          <div className="flex h-full items-center justify-center text-sm text-gray-400">
            加载中…
          </div>
        )}

        {isEmpty && (
          <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center px-4 pb-10 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-2xl font-bold text-white shadow-lg shadow-brand/25">
              D
            </div>
            <h1 className="mb-2 text-2xl font-semibold text-gray-800">嗨，我是 DeepSeek</h1>
            <p className="mb-8 text-sm text-gray-500">有什么可以帮你的？试试下面的问题</p>
            <div className="flex w-full flex-col gap-2 sm:flex-row">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="flex-1 rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-3 text-left text-[13px] leading-snug text-gray-600 transition hover:border-brand/40 hover:bg-brand-soft hover:text-gray-800"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {!isEmpty && (
          <div className="mx-auto max-w-3xl space-y-6 py-6">
            {messages.map((m, idx) => (
              <MessageItem
                key={m.id}
                message={m}
                streaming={streaming && idx === messages.length - 1}
              />
            ))}
            <div className="h-4" />
          </div>
        )}
      </div>

      {showJump && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-500 shadow-md hover:text-gray-800"
        >
          <IconArrowDown size={14} />
          回到底部
        </button>
      )}
    </div>
  )
}
