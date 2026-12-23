import { useState } from 'react'
import { MODEL_LABELS, type Message } from '../types'
import { IconCheck, IconCopy } from './icons'
import Markdown from './Markdown'
import SearchResults from './SearchResults'
import ThinkingBlock from './ThinkingBlock'

interface MessageItemProps {
  message: Message
  streaming: boolean
}

function AssistantAvatar() {
  return (
    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
      D
    </div>
  )
}

export default function MessageItem({ message, streaming }: MessageItemProps) {
  if (message.role === 'user') {
    return (
      <div className="animate-fade-in flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-soft px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words text-gray-800 md:max-w-[75%]">
          {message.content}
        </div>
      </div>
    )
  }

  const isStreaming = streaming && message.status === 'streaming'
  const hasReasoning = Boolean(message.reasoning_content)
  const hasAnswer = message.content.length > 0
  const showSearchBlock =
    Boolean(message.search_enabled) &&
    (message.searchStatus !== undefined ||
      (message.search_results && message.search_results.length > 0))

  return (
    <div className="animate-fade-in group flex gap-3">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {showSearchBlock && (
          <SearchResults
            results={message.search_results}
            status={message.searchStatus}
            message={message.searchMessage}
          />
        )}

        {hasReasoning && (
          <ThinkingBlock
            content={message.reasoning_content ?? ''}
            streaming={isStreaming}
            hasAnswer={hasAnswer}
          />
        )}

        {hasAnswer && <Markdown content={message.content} />}

        {isStreaming && !hasAnswer && !hasReasoning && message.searchStatus !== 'searching' && (
          <div className="flex items-center gap-1.5 py-1 text-sm text-gray-400">
            <span className="dot-blink">●</span>
            <span className="dot-blink [animation-delay:150ms]">●</span>
            <span className="dot-blink [animation-delay:300ms]">●</span>
          </div>
        )}

        {isStreaming && hasReasoning && !hasAnswer && (
          <div className="text-sm text-gray-400">正在组织回答…</div>
        )}

        {message.status === 'stopped' && !isStreaming && (
          <div className="mt-2 text-xs text-gray-400">已停止生成</div>
        )}

        {message.status === 'error' && (
          <div className="mt-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
            {message.error || '生成失败，请稍后重试'}
          </div>
        )}

        {!isStreaming && message.model && (
          <div className="mt-2 flex items-center gap-2 text-xs text-gray-400">
            <span className="rounded bg-gray-100 px-1.5 py-0.5">{MODEL_LABELS[message.model]}</span>
            {hasAnswer && <CopyButton text={message.content} />}
          </div>
        )}
      </div>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title="复制回答"
      className="flex items-center gap-1 rounded px-1 py-0.5 text-gray-400 opacity-0 transition hover:bg-gray-100 hover:text-gray-600 group-hover:opacity-100"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          /* ignore */
        }
      }}
    >
      {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
      {copied ? '已复制' : '复制'}
    </button>
  )
}
