import type { Conversation, LogicalModel, Message } from '../types'
import { apiFetch } from './http'

export interface ConversationListResponse {
  items: Conversation[]
  total: number
}

export interface ConversationDetail extends Conversation {
  messages: Message[]
}

export function listConversations(page = 1, size = 50) {
  return apiFetch<ConversationListResponse>(`/conversations?page=${page}&size=${size}`)
}

export function createConversation(model: LogicalModel = 'flash') {
  return apiFetch<Conversation>('/conversations', { method: 'POST', body: { model } })
}

export function getConversation(id: number) {
  return apiFetch<ConversationDetail>(`/conversations/${id}`)
}

export function updateConversation(id: number, patch: { title?: string; model?: LogicalModel }) {
  return apiFetch<Conversation>(`/conversations/${id}`, { method: 'PATCH', body: patch })
}

export function deleteConversation(id: number) {
  return apiFetch<void>(`/conversations/${id}`, { method: 'DELETE' })
}
