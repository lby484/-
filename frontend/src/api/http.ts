const API_BASE = '/api'
const TOKEN_KEY = 'ds_access_token'

let accessToken: string | null = localStorage.getItem(TOKEN_KEY)
let refreshPromise: Promise<string | null> | null = null
let onAuthExpired: (() => void) | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export function getAccessToken() {
  return accessToken
}

export function setAuthExpiredHandler(handler: () => void) {
  onAuthExpired = handler
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** 用 httpOnly refresh cookie 换新 access token；并发调用共享同一个请求 */
export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        })
        if (!res.ok) return null
        const data = await res.json()
        setAccessToken(data.access_token)
        return data.access_token as string
      } catch {
        return null
      } finally {
        refreshPromise = null
      }
    })()
  }
  return refreshPromise
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json()
    if (typeof data?.detail === 'string') return data.detail
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) return data.detail[0].msg
    return `请求失败 (${res.status})`
  } catch {
    return `请求失败 (${res.status})`
  }
}

interface RequestOptions {
  method?: string
  body?: unknown
  auth?: boolean
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = options

  // 没有 access token 时直接用 refresh cookie 换一个，避免无意义的 401
  if (auth && !accessToken) {
    const token = await refreshAccessToken()
    if (!token) {
      onAuthExpired?.()
      throw new ApiError('未登录', 401)
    }
  }

  const doRequest = async () => {
    const headers: Record<string, string> = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (auth && accessToken) headers['Authorization'] = `Bearer ${accessToken}`
    return fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  }

  let res = await doRequest()
  if (res.status === 401 && auth && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
    const token = await refreshAccessToken()
    if (token) {
      res = await doRequest()
    } else {
      setAccessToken(null)
      onAuthExpired?.()
    }
  }
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
