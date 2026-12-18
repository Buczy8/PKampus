import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AxiosError, type AxiosAdapter, type AxiosResponse } from 'axios'
import { apiClient } from '@/api/client'
import { CardAccountError, getResidentCard } from '@/api/profile'

const originalAdapter = apiClient.defaults.adapter

function cardPayload() {
  return {
    firstName: 'Anna',
    lastName: 'Nowak',
    dormitoryName: 'DS-1 Rumcajs',
    dormitoryCode: 'DS-1',
    roomNumber: '101',
    academicYear: '2025/2026',
    avatarUrl: null,
    status: 'ACTIVE',
    dayCode: 'PK42',
    dayColorHex: '#004785',
    dayColorName: 'Granat',
    serverTime: '2026-01-15T12:00:00Z',
  }
}

function adapterFor(status: number, data: unknown): AxiosAdapter {
  return async (config) => {
    const response: AxiosResponse = {
      data,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      headers: {},
      config,
    }
    if (status >= 200 && status < 300) return response
    throw new AxiosError(
      `Request failed with status code ${status}`,
      AxiosError.ERR_BAD_REQUEST,
      config,
      undefined,
      response,
    )
  }
}

beforeEach(() => {
  apiClient.defaults.adapter = adapterFor(200, {
    success: true,
    data: cardPayload(),
    timestamp: '2026-01-15T00:00:00Z',
  })
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
})

describe('getResidentCard', () => {
  it('returns the card payload from the ApiResponse envelope', async () => {
    // Arrange / Act
    const card = await getResidentCard()

    // Assert
    expect(card.dayCode).toBe('PK42')
    expect(card.lastName).toBe('Nowak')
  })

  it('maps a blocked account response to CardAccountError', async () => {
    // Arrange
    apiClient.defaults.adapter = adapterFor(403, {
      success: false,
      message: 'ACCOUNT_BLOCKED',
      data: null,
      timestamp: '2026-01-15T00:00:00Z',
    })

    // Act / Assert
    await expect(getResidentCard()).rejects.toMatchObject({
      name: 'CardAccountError',
      code: 'ACCOUNT_BLOCKED',
    })
    await expect(getResidentCard()).rejects.toBeInstanceOf(CardAccountError)
  })

  it('maps checked-out and inactive accounts', async () => {
    // Arrange
    apiClient.defaults.adapter = adapterFor(403, {
      success: false,
      message: 'ACCOUNT_CHECKED_OUT',
      data: null,
      timestamp: '2026-01-15T00:00:00Z',
    })

    // Act / Assert
    await expect(getResidentCard()).rejects.toMatchObject({ code: 'ACCOUNT_CHECKED_OUT' })

    apiClient.defaults.adapter = adapterFor(403, {
      success: false,
      message: 'ACCOUNT_NOT_ACTIVE',
      data: null,
      timestamp: '2026-01-15T00:00:00Z',
    })
    await expect(getResidentCard()).rejects.toMatchObject({ code: 'ACCOUNT_NOT_ACTIVE' })
  })
})
