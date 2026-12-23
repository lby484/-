import { create } from 'zustand'
import * as authApi from '../api/auth'
import { setAuthExpiredHandler } from '../api/http'
import type { User } from '../types'

interface AuthState {
  user: User | null
  initialized: boolean
  bootstrap: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  register: (email: string, username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  initialized: false,

  bootstrap: async () => {
    setAuthExpiredHandler(() => set({ user: null }))
    try {
      // 有 access token 直接用；没有时 apiFetch 内部会用 refresh cookie 换新 token
      const user = await authApi.fetchMe()
      set({ user, initialized: true })
    } catch {
      set({ user: null, initialized: true })
    }
  },

  login: async (email, password) => {
    const user = await authApi.login(email, password)
    set({ user })
  },

  register: async (email, username, password) => {
    const user = await authApi.register(email, username, password)
    set({ user })
  },

  logout: async () => {
    await authApi.logout().catch(() => undefined)
    set({ user: null })
  },
}))
