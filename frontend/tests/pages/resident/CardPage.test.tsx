import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError, type AxiosAdapter, type AxiosResponse } from 'axios'
import { apiClient } from '@/api/client'
import { CardPage } from '@/pages/resident/CardPage'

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

function jsonAdapter(status: number, data: unknown): AxiosAdapter {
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

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => online,
  })
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

function renderCard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  setOnline(true)
  apiClient.defaults.adapter = jsonAdapter(200, {
    success: true,
    data: cardPayload(),
    timestamp: '2026-01-15T00:00:00Z',
  })
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  setOnline(true)
})

describe('CardPage', { concurrent: false }, () => {
  it('renders the live card when the device is online', async () => {
    // Arrange / Act
    renderCard()

    // Assert
    expect(await screen.findByText('Nowak Anna')).toBeInTheDocument()
    expect(screen.getByText('PK42')).toBeInTheDocument()
    expect(screen.getByText('Granat')).toBeInTheDocument()
    expect(screen.getByText('101')).toBeInTheDocument()
  })

  it('blocks the card while offline and does not show resident data', async () => {
    // Arrange
    setOnline(false)

    // Act
    renderCard()

    // Assert
    expect(await screen.findByText('Brak połączenia sieciowego')).toBeInTheDocument()
    expect(
      screen.getByText('Weryfikacja dynamiczna wymaga połączenia z serwerem. Okazanie karty offline jest nieważne.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Nowak Anna')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pełny ekran' })).toBeDisabled()
  })

  it('hides a previously loaded card after the connection drops', async () => {
    // Arrange
    renderCard()
    expect(await screen.findByText('Nowak Anna')).toBeInTheDocument()

    // Act
    setOnline(false)

    // Assert
    expect(await screen.findByText('Brak połączenia sieciowego')).toBeInTheDocument()
    expect(screen.queryByText('Nowak Anna')).not.toBeInTheDocument()
  })

  it('shows the same offline board when the card request fails', async () => {
    // Arrange
    apiClient.defaults.adapter = async () => {
      throw new AxiosError('Network Error')
    }

    // Act
    renderCard()

    // Assert
    expect(await screen.findByText('Brak połączenia sieciowego')).toBeInTheDocument()
    expect(screen.queryByText('Nowak Anna')).not.toBeInTheDocument()
  })

  it('shows a blocked-account board instead of the card', async () => {
    // Arrange
    apiClient.defaults.adapter = jsonAdapter(403, {
      success: false,
      message: 'ACCOUNT_BLOCKED',
      data: null,
      timestamp: '2026-01-15T00:00:00Z',
    })

    // Act
    renderCard()

    // Assert
    expect(await screen.findByText('Konto zablokowane')).toBeInTheDocument()
    expect(
      screen.getByText('Konto zablokowane administracyjnie — karta nie uprawnia do wstępu do budynku.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Brak połączenia sieciowego')).not.toBeInTheDocument()
  })

  it('shows a checked-out board for a former resident', async () => {
    // Arrange
    apiClient.defaults.adapter = jsonAdapter(403, {
      success: false,
      message: 'ACCOUNT_CHECKED_OUT',
      data: null,
      timestamp: '2026-01-15T00:00:00Z',
    })

    // Act
    renderCard()

    // Assert
    expect(await screen.findByText('Konto wygasłe / wymeldowane')).toBeInTheDocument()
  })
})
