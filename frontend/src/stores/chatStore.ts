import { create } from 'zustand'
import { streamChat } from '../api/chat'
import * as convApi from '../api/conversations'
import type { LogicalModel, Message } from '../types'
import { useConversationStore } from './conversationStore'

const SETTINGS_KEY = 'ds_chat_settings'

interface Settings {
  model: LogicalModel
  thinking: boolean
  search: boolean
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        model: parsed.model === 'v4-pro' ? 'v4-pro' : 'flash',
        thinking: Boolean(parsed.thinking),
        search: Boolean(parsed.search),
      }
    }
  } catch {
    /* ignore */
  }
  return { model: 'flash', thinking: false, search: false }
}

function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

interface ChatState extends Settings {
  messages: Message[]
  streaming: boolean
  loadingConversation: boolean
  setModel: (model: LogicalModel) => void
  toggleThinking: () => void
  toggleSearch: () => void
  openConversation: (id: number) => Promise<void>
  newChat: () => void
  removeConversationLocal: (id: number) => void
  send: (content: string) => Promise<void>
  stop: () => void
}

let controller: AbortController | null = null
/** 用于丢弃已过期的流式会话回调（切换/新建会话后旧流仍可能回调） */
let session = 0

export const useChatStore = create<ChatState>((set, get) => {
  const initial = loadSettings()

  const persistSettings = () => {
    const { model, thinking, search } = get()
    saveSettings({ model, thinking, search })
  }

  return {
    ...initial,
    messages: [],
    streaming: false,
    loadingConversation: false,

    setModel: (model) => {
      set({ model })
      persistSettings()
      const activeId = useConversationStore.getState().activeId
      if (activeId) void useConversationStore.getState().setModel(activeId, model)
    },

    toggleThinking: () => {
      set((s) => ({ thinking: !s.thinking }))
      persistSettings()
    },

    toggleSearch: () => {
      set((s) => ({ search: !s.search }))
      persistSettings()
    },

    openConversation: async (id) => {
      get().stop()
      session += 1
      const mySession = session
      useConversationStore.getState().setActive(id)
      set({ loadingConversation: true, messages: [] })
      try {
        const detail = await convApi.getConversation(id)
        if (mySession !== session) return
        set({
          messages: detail.messages.map((m) =>
            m.status === 'streaming' ? { ...m, status: 'stopped' } : m,
          ),
          model: detail.model === 'v4-pro' ? 'v4-pro' : 'flash',
        })
        saveSettings({
          model: detail.model === 'v4-pro' ? 'v4-pro' : 'flash',
          thinking: get().thinking,
          search: get().search,
        })
      } catch (err) {
        console.error('load conversation failed', err)
      } finally {
        if (mySession === session) set({ loadingConversation: false })
      }
    },

    newChat: () => {
      get().stop()
      session += 1
      useConversationStore.getState().setActive(null)
      set({ messages: [], loadingConversation: false })
    },

    removeConversationLocal: (id) => {
      if (useConversationStore.getState().activeId === id) {
        get().newChat()
      }
    },

    stop: () => {
      if (controller) {
        controller.abort()
        controller = null
      }
    },

    send: async (rawContent) => {
      const content = rawContent.trim()
      if (!content || get().streaming) return

      const mySession = session + 1
      session = mySession
      const { model, thinking, search } = get()
      const convStore = useConversationStore.getState()

      let conversationId = convStore.activeId
      if (!conversationId) {
        try {
          const conv = await convStore.create(model)
          if (mySession !== session) return
          conversationId = conv.id
          convStore.setActive(conv.id)
        } catch (err) {
          console.error('create conversation failed', err)
          set((s) => ({
            messages: [
              ...s.messages,
              {
                id: -Date.now(),
                conversation_id: 0,
                role: 'assistant',
                content: '',
                status: 'error',
                error: err instanceof Error ? err.message : '创建会话失败',
                created_at: new Date().toISOString(),
              },
            ],
          }))
          return
        }
      }

      const nowIso = new Date().toISOString()
      const userMsg: Message = {
        id: -Date.now(),
        conversation_id: conversationId,
        role: 'user',
        content,
        model,
        thinking_enabled: thinking,
        search_enabled: search,
        status: 'done',
        created_at: nowIso,
      }
      const assistant: Message = {
        id: userMsg.id - 1,
        conversation_id: conversationId,
        role: 'assistant',
        content: '',
        reasoning_content: '',
        model,
        thinking_enabled: thinking,
        search_enabled: search,
        search_results: null,
        status: 'streaming',
        created_at: nowIso,
        ...(search ? { searchStatus: 'searching' as const } : {}),
      }

      set((s) => ({ messages: [...s.messages, userMsg, assistant], streaming: true }))

      const ids = { user: userMsg.id, assistant: assistant.id }
      let dirty = false

      const sync = () => {
        if (mySession !== session) return
        set((s) => ({
          messages: s.messages.map((m) => {
            if (m.id === ids.assistant) return { ...assistant }
            if (m.id === ids.user) return { ...userMsg }
            return m
          }),
        }))
      }
      const scheduleSync = () => {
        if (dirty) return
        dirty = true
        requestAnimationFrame(() => {
          dirty = false
          sync()
        })
      }

      const localController = new AbortController()
      controller = localController
      let finishedByDoneEvent = false

      try {
        await streamChat(
          { conversation_id: conversationId, content, model, thinking, search },
          localController.signal,
          (event, data) => {
            if (mySession !== session) return
            switch (event) {
              case 'message_start': {
                const ids2 = data as { user_message_id: number; assistant_message_id: number }
                userMsg.id = ids2.user_message_id
                assistant.id = ids2.assistant_message_id
                ids.user = ids2.user_message_id
                ids.assistant = ids2.assistant_message_id
                sync()
                break
              }
              case 'search_status': {
                const d = data as { status: 'searching' | 'failed'; message?: string }
                assistant.searchStatus = d.status
                assistant.searchMessage = d.message
                scheduleSync()
                break
              }
              case 'search_results': {
                const d = data as { results: Message['search_results'] }
                assistant.search_results = d.results ?? []
                assistant.searchStatus = undefined
                scheduleSync()
                break
              }
              case 'reasoning': {
                assistant.reasoning_content = (assistant.reasoning_content ?? '') + (data as { delta: string }).delta
                scheduleSync()
                break
              }
              case 'content': {
                assistant.content += (data as { delta: string }).delta
                scheduleSync()
                break
              }
              case 'title': {
                const d = data as { conversation_id: number; title: string }
                useConversationStore.getState().patchLocal(d.conversation_id, { title: d.title })
                break
              }
              case 'done': {
                assistant.status = 'done'
                finishedByDoneEvent = true
                sync()
                if (mySession === session) set({ streaming: false })
                break
              }
              case 'error': {
                const d = data as { message: string }
                assistant.status = 'error'
                assistant.error = d.message
                finishedByDoneEvent = true
                sync()
                if (mySession === session) set({ streaming: false })
                break
              }
            }
          },
        )
      } catch (err) {
        if (mySession === session) {
          if (localController.signal.aborted) {
            assistant.status = 'stopped'
          } else {
            assistant.status = 'error'
            assistant.error = err instanceof Error ? err.message : '连接中断，请重试'
          }
          sync()
        }
      } finally {
        if (mySession === session) {
          if (!finishedByDoneEvent && assistant.status === 'streaming') assistant.status = 'stopped'
          controller = null
          sync()
          set({ streaming: false })
        }
        void useConversationStore.getState().fetchList()
      }
    },
  }
})
