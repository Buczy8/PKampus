import { beforeEach, describe, expect, it } from 'vitest'
import {
  bumpAuthSessionEpoch,
  clearAuthTokens,
  getAccessToken,
  getAuthSessionEpoch,
  getRefreshToken,
  setAuthTokens,
} from '@/lib/auth-storage'

describe('auth storage', () => {
  beforeEach(() => {
    clearAuthTokens()
  })

  it('stores and reads both tokens', () => {
    // Arrange / Act
    setAuthTokens('access-1', 'refresh-1')

    // Assert
    expect(getAccessToken()).toBe('access-1')
    expect(getRefreshToken()).toBe('refresh-1')
  })

  it('clears both tokens on logout', () => {
    // Arrange
    setAuthTokens('access-1', 'refresh-1')

    // Act
    clearAuthTokens()

    // Assert
    expect(getAccessToken()).toBeNull()
    expect(getRefreshToken()).toBeNull()
  })

  it('bumps the session epoch on every token change', () => {
    // Arrange
    const initial = getAuthSessionEpoch()

    // Act
    setAuthTokens('access-1', 'refresh-1')
    const afterLogin = bumpAuthSessionEpoch()
    clearAuthTokens()

    // Assert
    expect(afterLogin).toBe(initial + 2)
    expect(getAuthSessionEpoch()).toBe(initial + 3)
  })
})
