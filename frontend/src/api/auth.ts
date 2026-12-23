import type { User } from '../types'
import { apiFetch, setAccessToken } from './http'

export interface TokenResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}

export async function login(email: string, password: string) {
  const data = await apiFetch<TokenResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  })
  setAccessToken(data.access_token)
  return data.user
}

export async function register(email: string, username: string, password: string) {
  const data = await apiFetch<TokenResponse>('/auth/register', {
    method: 'POST',
    body: { email, username, password },
    auth: false,
  })
  setAccessToken(data.access_token)
  return data.user
}

export async function fetchMe() {
  return apiFetch<User>('/auth/me')
}

export async function logout() {
  try {
    await apiFetch<void>('/auth/logout', { method: 'POST', auth: false })
  } finally {
    setAccessToken(null)
  }
}
