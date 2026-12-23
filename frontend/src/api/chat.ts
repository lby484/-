import type { LogicalModel, SearchResult } from '../types'
import { getAccessToken, refreshAccessToken } from './http'

export interface ChatRequest {
  conversation_id: number
  content: string
  model: LogicalModel
  thinking: boolean
  search: boolean
}

export type StreamEventName =
  | 'message_start'
  | 'search_status'
  | 'search_results'
  | 'reasoning'
  | 'content'
  | 'title'
  | 'done'
  | 'error'

export interface StreamEventPayloads {
  message_start: { conversation_id: number; user_message_id: number; assistant_message_id: number }
  search_status: { status: 'searching' | 'failed'; message?: string }
  search_results: { results: SearchResult[] }
  reasoning: { delta: string }
  content: { delta: string }
  title: { conversation_id: number; title: string }
  done: { message_id: number; conversation_id: number; usage?: { prompt_tokens?: number; completion_tokens?: number } }
  error: { message: string }
}

type Handler = <E extends StreamEventName>(event: E, data: StreamEventPayloads[E]) => void

export async function streamChat(req: ChatRequest, signal: AbortSignal, onEvent: Handler): Promise<void> {
  const doFetch = () =>
    fetch('/api/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getAccessToken() ?? ''}`,
      },
      body: JSON.stringify(req),
      signal,
    })

  let res = await doFetch()
  if (res.status === 401) {
    const token = await refreshAccessToken()
    if (token && !signal.aborted) res = await doFetch()
  }
  if (!res.ok) {
    let message = `请求失败 (${res.status})`
    try {
      const data = await res.json()
      if (typeof data?.detail === 'string') message = data.detail
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  if (!res.body) throw new Error('浏览器不支持流式响应')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const dispatch = (raw: string) => {
    let event = 'message'
    const dataLines: string[] = []
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    if (!dataLines.length) return
    try {
      const data = JSON.parse(dataLines.join('\n'))
      onEvent(event as StreamEventName, data)
    } catch {
      /* 忽略无法解析的块 */
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx: number
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 2)
        dispatch(raw)
      }
    }
    if (buffer.trim()) dispatch(buffer)
  } finally {
    reader.releaseLock()
  }
}
