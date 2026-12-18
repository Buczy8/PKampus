import type { Page, Route } from '@playwright/test'
import type { ApiResponse, AuthResponse, UserProfile } from '../src/api/types'

export type ApiStub = {
  data?: unknown
  status?: number
  message?: string
}

/**
 * Answers every /api/v1 request locally so browser tests stay deterministic
 * and do not depend on a running backend, database or MinIO.
 */
export async function stubApi(page: Page, stubs: Record<string, ApiStub> = {}): Promise<void> {
  await page.route('**/api/v1/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '')
    const stub = stubs[path] ?? { data: [] }
    const status = stub.status ?? 200
    const body: ApiResponse<unknown> =
      status >= 400
        ? {
            success: false,
            message: stub.message ?? 'Request failed',
            data: null,
            timestamp: new Date().toISOString(),
          }
        : {
            success: true,
            data: 'data' in stub ? stub.data : [],
            message: stub.message,
            timestamp: new Date().toISOString(),
          }

    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })
  })
}

export function testUser(role = 'RESIDENT', status = 'ACTIVE'): UserProfile {
  return {
    id: 'u1',
    email: 'anna@pk.edu.pl',
    firstName: 'Anna',
    lastName: 'Nowak',
    phoneNumber: '123456789',
    role,
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

export function testAuth(user: UserProfile): AuthResponse {
  return {
    token: 'browser-access-token',
    tokenType: 'Bearer',
    expiresInSeconds: 900,
    refreshToken: 'browser-refresh-token',
    refreshExpiresInSeconds: 604800,
    user,
  }
}
