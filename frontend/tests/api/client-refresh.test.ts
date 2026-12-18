import axios, {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type ClientModule = typeof import('@/api/client')
type StorageModule = typeof import('@/lib/auth-storage')

const originalAdapter = axios.defaults.adapter

type RecordedRequest = {
  url: string
  authorization: string | undefined
}

let client: ClientModule
let storage: StorageModule
let requests: RecordedRequest[] = []
let refreshCalls = 0
let assign: ReturnType<typeof vi.fn>
let refreshDelayMs = 0
let refreshStatus = 200
let meAttempts = 0
let meAlwaysUnauthorized = false
let onRefresh: (() => void) | null = null

function pathOf(config: InternalAxiosRequestConfig): string {
  return String(config.url ?? '')
}

function ok(config: InternalAxiosRequestConfig, data: unknown): AxiosResponse {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  }
}

function fail(config: InternalAxiosRequestConfig, status: number, message: string): never {
  const response: AxiosResponse = {
    data: { success: false, message, data: null, timestamp: '2026-01-15T00:00:00Z' },
    status,
    statusText: 'Error',
    headers: {},
    config,
  }
  throw new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    response,
  )
}

const scriptedAdapter: AxiosAdapter = async (config) => {
  const path = pathOf(config)
  const authorization = config.headers.get('Authorization')
  requests.push({
    url: path,
    authorization: typeof authorization === 'string' ? authorization : undefined,
  })

  if (path.includes('/auth/refresh')) {
    refreshCalls += 1
    if (refreshDelayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, refreshDelayMs)
      })
    }
    onRefresh?.()
    if (refreshStatus !== 200) {
      fail(config, refreshStatus, 'Refresh token expired')
    }
    return ok(config, {
      success: true,
      data: {
        token: 'access-new',
        tokenType: 'Bearer',
        expiresInSeconds: 900,
        refreshToken: 'refresh-new',
        refreshExpiresInSeconds: 604800,
        user: null,
      },
      timestamp: '2026-01-15T00:00:00Z',
    })
  }

  if (path.includes('/auth/login')) {
    fail(config, 401, 'Nieprawidłowe hasło')
  }

  if (path.includes('/auth/me')) {
    meAttempts += 1
    const authorization = config.headers.get('Authorization')
    const accepted =
      authorization === 'Bearer access-new' || authorization === 'Bearer access-newer'
    if (meAlwaysUnauthorized || !accepted) {
      fail(config, 401, 'Unauthorized')
    }
    return ok(config, {
      success: true,
      data: { id: 'u1' },
      timestamp: '2026-01-15T00:00:00Z',
    })
  }

  return ok(config, { success: true, data: null, timestamp: '2026-01-15T00:00:00Z' })
}

async function loadModules() {
  vi.resetModules()
  axios.defaults.adapter = scriptedAdapter
  storage = await import('@/lib/auth-storage')
  client = await import('@/api/client')
}

beforeEach(async () => {
  requests = []
  refreshCalls = 0
  refreshDelayMs = 0
  refreshStatus = 200
  meAttempts = 0
  meAlwaysUnauthorized = false
  onRefresh = null
  assign = vi.fn()
  vi.stubGlobal('location', { pathname: '/dashboard', assign })
  await loadModules()
  storage.setAuthTokens('access-old', 'refresh-old')
})

afterEach(() => {
  axios.defaults.adapter = originalAdapter
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('apiClient token refresh', () => {
  it('refreshes an expired access token and retries the original request', async () => {
    // Arrange / Act
    const response = await client.apiClient.get('/auth/me')

    // Assert
    expect(response.data.data).toEqual({ id: 'u1' })
    expect(refreshCalls).toBe(1)
    expect(storage.getAccessToken()).toBe('access-new')
    expect(storage.getRefreshToken()).toBe('refresh-new')
    const meRequests = requests.filter((request) => request.url.includes('/auth/me'))
    expect(meRequests).toHaveLength(2)
    expect(meRequests[0].authorization).toBe('Bearer access-old')
    expect(meRequests[1].authorization).toBe('Bearer access-new')
  })

  it('shares one refresh call across concurrent 401 responses', async () => {
    // Arrange
    refreshDelayMs = 30

    // Act
    const [first, second] = await Promise.all([
      client.apiClient.get('/auth/me'),
      client.apiClient.get('/auth/me'),
    ])

    // Assert
    expect(first.data.data).toEqual({ id: 'u1' })
    expect(second.data.data).toEqual({ id: 'u1' })
    expect(refreshCalls).toBe(1)
  })

  it('clears the session and redirects to login when refresh fails', async () => {
    // Arrange
    refreshStatus = 401

    // Act / Assert
    await expect(client.apiClient.get('/auth/me')).rejects.toBeInstanceOf(AxiosError)
    expect(storage.getAccessToken()).toBeNull()
    expect(storage.getRefreshToken()).toBeNull()
    expect(assign).toHaveBeenCalledWith('/login')
  })

  it('does not refresh a rejected login request', async () => {
    // Arrange
    storage.clearAuthTokens()

    // Act / Assert
    await expect(
      client.apiClient.post('/auth/login', { email: 'anna@pk.edu.pl', password: 'bad' }),
    ).rejects.toBeInstanceOf(AxiosError)
    expect(refreshCalls).toBe(0)
    expect(assign).not.toHaveBeenCalled()
  })

  it('does not refresh twice when the retried request is still unauthorized', async () => {
    // Arrange
    meAlwaysUnauthorized = true

    // Act / Assert
    await expect(client.apiClient.get('/auth/me')).rejects.toBeInstanceOf(AxiosError)
    expect(refreshCalls).toBe(1)
    expect(meAttempts).toBe(2)
  })

  it('keeps a newer login when refresh fails after the session changed', async () => {
    // Arrange
    refreshStatus = 401
    onRefresh = () => {
      storage.setAuthTokens('access-newer', 'refresh-newer')
    }

    // Act
    const response = await client.apiClient.get('/auth/me')

    // Assert
    expect(response.data.data).toEqual({ id: 'u1' })
    expect(storage.getAccessToken()).toBe('access-newer')
    expect(storage.getRefreshToken()).toBe('refresh-newer')
    expect(assign).not.toHaveBeenCalled()
    const retried = requests.filter((request) => request.url.includes('/auth/me')).at(-1)
    expect(retried?.authorization).toBe('Bearer access-newer')
  })
})
