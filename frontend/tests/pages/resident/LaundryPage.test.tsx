import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { type AxiosAdapter, type AxiosResponse } from 'axios'
import { apiClient } from '@/api/client'
import type {
  LaundryBooking,
  LaundrySchedule,
  UserProfile,
} from '@/api/types'
import { LaundryPage } from '@/pages/resident/LaundryPage'
import {
  addDaysToIsoDate,
  formatDayChipLabel,
  warsawDayRange,
} from '@/lib/laundry-dates'

const originalAdapter = apiClient.defaults.adapter

const resident: UserProfile = {
  id: 'u1',
  email: 'anna@pk.edu.pl',
  firstName: 'Anna',
  lastName: 'Nowak',
  phoneNumber: '123456789',
  role: 'RESIDENT',
  status: 'ACTIVE',
  dormitoryName: 'DS-1 Rumcajs',
  createdAt: '2026-01-01T00:00:00Z',
}

function booking(
  id: string,
  startTime: string,
  status: LaundryBooking['status'] = 'CONFIRMED',
): LaundryBooking {
  return {
    id,
    machineId: 'm1',
    machineIdentifier: 'Pralka 1',
    userId: 'u1',
    startTime,
    endTime: new Date(new Date(startTime).getTime() + 90 * 60_000).toISOString(),
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

function scheduleForRange(from: string, to: string): LaundrySchedule {
  const days = []
  let date = from
  while (date <= to) {
    days.push({ date, slots: [] })
    date = addDaysToIsoDate(date, 1)
  }
  return {
    openingTime: '07:00',
    closingTime: '23:00',
    slotDurationMinutes: 90,
    machines: [
      {
        id: 'm1',
        identifier: 'Pralka 1',
        floorLocation: 'Parter',
        status: 'AVAILABLE',
      },
    ],
    days,
  }
}

function jsonResponse(config: Parameters<AxiosAdapter>[0], data: unknown): AxiosResponse {
  return {
    data: {
      success: true,
      data,
      timestamp: '2026-01-17T12:00:00Z',
    },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  }
}

function laundryAdapter(bookings: LaundryBooking[]): AxiosAdapter {
  return async (config) => {
    const url = config.url ?? ''
    if (url.includes('/laundry/schedule')) {
      const params = config.params as { from: string; to: string }
      return jsonResponse(config, scheduleForRange(params.from, params.to))
    }
    if (url.includes('/laundry/bookings/me')) {
      return jsonResponse(config, bookings)
    }
    throw new Error(`Unexpected request: ${url}`)
  }
}

function renderLaundry() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/laundry']}>
        <Routes>
          <Route element={<Outlet context={resident} />}>
            <Route path="/laundry" element={<LaundryPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // Saturday: the 7-day schedule spans two Monday–Sunday calendar weeks.
  vi.setSystemTime(new Date('2026-01-17T12:00:00Z'))
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  vi.useRealTimers()
})

describe('LaundryPage booking limits', { concurrent: false }, () => {
  it('counts bookings in the calendar week of the selected day', async () => {
    // Arrange
    apiClient.defaults.adapter = laundryAdapter([
      booking('this-week-mon', '2026-01-12T10:00:00Z'),
      booking('this-week-wed', '2026-01-14T10:00:00Z', 'KEY_ISSUED'),
      booking('next-week-mon', '2026-01-19T10:00:00Z'),
      booking('cancelled', '2026-01-16T10:00:00Z', 'CANCELLED_USER'),
    ])
    const days = warsawDayRange(7)
    const nextMonday = days[2]
    const thisWeekLabel = `${formatDayChipLabel('2026-01-12')}–${formatDayChipLabel('2026-01-18')}`
    const nextWeekLabel = `${formatDayChipLabel('2026-01-19')}–${formatDayChipLabel('2026-01-25')}`

    // Act
    renderLaundry()

    // Assert
    expect(
      await screen.findByText(
        /Maks\. 1 aktywna rezerwacja na dzień kalendarzowy i maks\. 2 aktywne rezerwacje w tygodniu kalendarzowym/,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/oknie 7 dni/i)).not.toBeInTheDocument()
    expect(
      await screen.findByText(
        `Wybrany dzień: 0 / 1 · tydzień ${thisWeekLabel}: 2 / 2`,
      ),
    ).toBeInTheDocument()

    // Act
    fireEvent.click(screen.getByRole('button', { name: formatDayChipLabel(nextMonday) }))

    // Assert
    expect(
      await screen.findByText(
        `Wybrany dzień: 1 / 1 · tydzień ${nextWeekLabel}: 1 / 2`,
      ),
    ).toBeInTheDocument()
  })
})
