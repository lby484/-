export type LogicalModel = 'flash' | 'v4-pro'

export const MODEL_LABELS: Record<LogicalModel, string> = {
  flash: 'DeepSeek Flash',
  'v4-pro': 'DeepSeek V4 Pro',
}

export const MODEL_DESCRIPTIONS: Record<LogicalModel, string> = {
  flash: '响应更快，日常对话首选',
  'v4-pro': '能力更强，适合复杂推理与长任务',
}

export interface User {
  id: number
  email: string
  username: string
  created_at: string
}

export interface Conversation {
  id: number
  title: string
  model: LogicalModel
  created_at: string
  updated_at: string
}

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

export type MessageStatus = 'done' | 'streaming' | 'error' | 'stopped'

export interface Message {
  id: number
  conversation_id: number
  role: 'user' | 'assistant'
  content: string
  reasoning_content?: string | null
  model?: LogicalModel | null
  thinking_enabled?: boolean
  search_enabled?: boolean
  search_results?: SearchResult[] | null
  status: MessageStatus
  created_at: string
  /** 仅前端使用的临时状态 */
  searchStatus?: 'searching' | 'failed'
  searchMessage?: string
  error?: string
}
