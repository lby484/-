import { create } from 'zustand'
import * as api from '../api/conversations'
import type { Conversation, LogicalModel } from '../types'

interface ConversationState {
  list: Conversation[]
  total: number
  loading: boolean
  activeId: number | null
  fetchList: () => Promise<void>
  create: (model: LogicalModel) => Promise<Conversation>
  rename: (id: number, title: string) => Promise<void>
  remove: (id: number) => Promise<void>
  setModel: (id: number, model: LogicalModel) => Promise<void>
  setActive: (id: number | null) => void
  patchLocal: (id: number, patch: Partial<Conversation>) => void
}

function sortByUpdated(list: Conversation[]) {
  return [...list].sort((a, b) => {
    const diff = new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    return diff !== 0 ? diff : b.id - a.id
  })
}

export const useConversationStore = create<ConversationState>((set, get) => ({
  list: [],
  total: 0,
  loading: false,
  activeId: null,

  fetchList: async () => {
    set({ loading: true })
    try {
      const data = await api.listConversations()
      set({ list: data.items, total: data.total })
    } catch (err) {
      console.error('fetch conversations failed', err)
    } finally {
      set({ loading: false })
    }
  },

  create: async (model) => {
    const conv = await api.createConversation(model)
    set((s) => ({ list: [conv, ...s.list], total: s.total + 1 }))
    return conv
  },

  rename: async (id, title) => {
    const trimmed = title.trim()
    if (!trimmed) return
    const updated = await api.updateConversation(id, { title: trimmed })
    set((s) => ({ list: s.list.map((c) => (c.id === id ? updated : c)) }))
  },

  remove: async (id) => {
    await api.deleteConversation(id)
    set((s) => ({
      list: s.list.filter((c) => c.id !== id),
      total: Math.max(0, s.total - 1),
      activeId: s.activeId === id ? null : s.activeId,
    }))
  },

  setModel: async (id, model) => {
    const prev = get().list.find((c) => c.id === id)
    if (prev && prev.model === model) return
    set((s) => ({ list: s.list.map((c) => (c.id === id ? { ...c, model } : c)) }))
    try {
      const updated = await api.updateConversation(id, { model })
      set((s) => ({ list: s.list.map((c) => (c.id === id ? updated : c)) }))
    } catch (err) {
      console.error('update model failed', err)
      if (prev) set((s) => ({ list: s.list.map((c) => (c.id === id ? prev : c)) }))
    }
  },

  setActive: (id) => set({ activeId: id }),

  patchLocal: (id, patch) => {
    set((s) => ({
      list: sortByUpdated(s.list.map((c) => (c.id === id ? { ...c, ...patch } : c))),
    }))
  },
}))
