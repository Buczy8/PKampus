import { describe, expect, it } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'
import { getApiErrorMessage } from '@/api/errors'

function axiosErrorWithMessage(status: number, message: string): AxiosError {
  const response = {
    status,
    data: { success: false, message, data: null, timestamp: '2026-01-15T00:00:00Z' },
  } as AxiosResponse
  return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', undefined, undefined, response)
}

describe('getApiErrorMessage', () => {
  it('prefers the backend message from the ApiResponse envelope', () => {
    // Arrange
    const error = axiosErrorWithMessage(400, 'Nieprawidłowy email')

    // Act
    const message = getApiErrorMessage(error, 'Fallback')

    // Assert
    expect(message).toBe('Nieprawidłowy email')
  })

  it('falls back to the axios message when the envelope has no message', () => {
    // Arrange
    const error = new AxiosError('Network Error')

    // Act
    const message = getApiErrorMessage(error, 'Fallback')

    // Assert
    expect(message).toBe('Network Error')
  })

  it('uses a plain Error message', () => {
    // Arrange / Act / Assert
    expect(getApiErrorMessage(new Error('Token expired'), 'Fallback')).toBe('Token expired')
  })

  it('uses the fallback for unknown values', () => {
    // Arrange / Act / Assert
    expect(getApiErrorMessage({ code: 'UNKNOWN' }, 'Fallback')).toBe('Fallback')
    expect(getApiErrorMessage(undefined)).toBe('Something went wrong')
  })
})
