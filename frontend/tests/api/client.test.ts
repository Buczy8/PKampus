import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AxiosAdapter, AxiosRequestHeaders, InternalAxiosRequestConfig } from 'axios'
import { apiClient } from '@/api/client'
import { clearAuthTokens, setAuthTokens } from '@/lib/auth-storage'

const originalAdapter = apiClient.defaults.adapter
let requests: InternalAxiosRequestConfig[] = []

const recordingAdapter: AxiosAdapter = async (config) => {
  requests.push(config)
  return {
    data: { success: true, data: null, timestamp: '2026-01-15T00:00:00Z' },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  }
}

beforeEach(() => {
  requests = []
  clearAuthTokens()
  apiClient.defaults.adapter = recordingAdapter
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
})

describe('apiClient request interceptor', () => {
  it('adds the Bearer token and JSON content type', async () => {
    // Arrange
    setAuthTokens('access-123', 'refresh-123')

    // Act
    await apiClient.get('/auth/me')

    // Assert
    expect(requests).toHaveLength(1)
    expect(requests[0].headers.get('Authorization')).toBe('Bearer access-123')
    expect(requests[0].headers.get('Content-Type')).toBe('application/json')
  })

  it('lets the browser set the multipart boundary for FormData uploads', async () => {
    // Arrange — exercise the interceptor directly: axios itself adds a default
    // content type in jsdom, while a real browser derives it from FormData.
    const form = new FormData()
    form.append('data', 'payload')
    const handler = apiClient.interceptors.request.handlers?.[0]
    if (!handler) throw new Error('Request interceptor is not registered')
    const config = {
      headers: { 'Content-Type': 'application/json' } as AxiosRequestHeaders,
      data: form,
    } as unknown as InternalAxiosRequestConfig

    // Act
    const result = await handler.fulfilled(config)

    // Assert
    expect(result.headers['Content-Type']).toBeUndefined()
  })

  it('omits the auth header for anonymous requests', async () => {
    // Arrange / Act
    await apiClient.get('/health')

    // Assert
    expect(requests[0].headers.get('Authorization')).toBeUndefined()
  })
})
