import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LaundryBooking, LaundryBookingStatus, RoomBusyInterval } from '@/api/types'
import {
  addDaysToIsoDate,
  calendarWeekRange,
  countActiveBookingsInCalendarWeek,
  countActiveBookingsOnDay,
  formatWarsawTimeRange,
  intervalsOverlap,
  isBookingCancellable,
  overlapsAnyBusy,
  warsawDateOf,
  warsawDateString,
  warsawDayRange,
  warsawHourOf,
  warsawLocalDateTimeToIso,
} from '@/lib/laundry-dates'

afterEach(() => {
  vi.useRealTimers()
})

function booking(id: string, startTime: string, status: LaundryBookingStatus): LaundryBooking {
  return {
    id,
    machineId: 'machine-1',
    machineIdentifier: 'P1',
    userId: 'u1',
    startTime,
    endTime: new Date(new Date(startTime).getTime() + 60 * 60_000).toISOString(),
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

describe('warsawDateString', () => {
  it('uses the Warsaw calendar date, not the UTC date', () => {
    // Arrange
    const beforeMidnight = new Date('2026-01-15T22:30:00Z')
    const afterMidnight = new Date('2026-01-15T23:30:00Z')

    // Act
    const first = warsawDateString(beforeMidnight)
    const second = warsawDateString(afterMidnight)

    // Assert
    expect(first).toBe('2026-01-15')
    expect(second).toBe('2026-01-16')
  })
})

describe('warsawDayRange', () => {
  it('returns consecutive Warsaw calendar days starting today', () => {
    // Arrange
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-28T23:30:00Z'))

    // Act
    const days = warsawDayRange(4)

    // Assert
    expect(days).toEqual(['2026-03-29', '2026-03-30', '2026-03-31', '2026-04-01'])
  })
})

describe('warsawLocalDateTimeToIso', () => {
  it('applies CET in winter', () => {
    // Arrange / Act
    const iso = warsawLocalDateTimeToIso('2026-01-15', '18:00')

    // Assert
    expect(iso).toBe('2026-01-15T17:00:00.000Z')
  })

  it('applies CEST in summer', () => {
    // Arrange / Act
    const iso = warsawLocalDateTimeToIso('2026-07-15', '18:00')

    // Assert
    expect(iso).toBe('2026-07-15T16:00:00.000Z')
  })
})

describe('formatWarsawTimeRange', () => {
  it('formats both instants in Warsaw local time', () => {
    // Arrange / Act
    const range = formatWarsawTimeRange('2026-01-15T17:00:00Z', '2026-01-15T19:00:00Z')

    // Assert
    expect(range).toBe('18:00 – 20:00')
  })
})

describe('isBookingCancellable', () => {
  const now = new Date('2026-01-15T12:00:00Z')

  it('allows cancelling a future confirmed booking', () => {
    // Arrange
    const item = booking('b1', '2026-01-16T17:00:00Z', 'CONFIRMED')

    // Act / Assert
    expect(isBookingCancellable(item, now)).toBe(true)
  })

  it('rejects past and already-key-issued bookings', () => {
    // Arrange
    const past = booking('b1', '2026-01-14T17:00:00Z', 'CONFIRMED')
    const keyIssued = booking('b2', '2026-01-16T17:00:00Z', 'KEY_ISSUED')
    const cancelled = booking('b3', '2026-01-16T17:00:00Z', 'CANCELLED_USER')

    // Act / Assert
    expect(isBookingCancellable(past, now)).toBe(false)
    expect(isBookingCancellable(keyIssued, now)).toBe(false)
    expect(isBookingCancellable(cancelled, now)).toBe(false)
  })
})

describe('calendarWeekRange', () => {
  it('returns the Monday–Sunday calendar week containing the selected date', () => {
    // Arrange / Act / Assert
    expect(calendarWeekRange('2026-01-14')).toEqual({
      startDate: '2026-01-12',
      endDate: '2026-01-18',
    })
    expect(calendarWeekRange('2026-01-12')).toEqual({
      startDate: '2026-01-12',
      endDate: '2026-01-18',
    })
    expect(calendarWeekRange('2026-01-18')).toEqual({
      startDate: '2026-01-12',
      endDate: '2026-01-18',
    })
  })

  it('crosses month and year boundaries', () => {
    // Arrange / Act / Assert
    expect(calendarWeekRange('2026-01-01')).toEqual({
      startDate: '2025-12-29',
      endDate: '2026-01-04',
    })
    expect(calendarWeekRange('2026-03-01')).toEqual({
      startDate: '2026-02-23',
      endDate: '2026-03-01',
    })
  })
})

describe('countActiveBookingsOnDay', () => {
  it('counts only active bookings starting on the selected Warsaw day', () => {
    // Arrange
    const items = [
      booking('confirmed', '2026-01-14T10:00:00Z', 'CONFIRMED'),
      booking('key-issued', '2026-01-14T22:30:00Z', 'KEY_ISSUED'),
      booking('previous-day', '2026-01-13T22:30:00Z', 'CONFIRMED'),
      booking('cancelled', '2026-01-14T12:00:00Z', 'CANCELLED_USER'),
      booking('completed', '2026-01-14T13:00:00Z', 'COMPLETED'),
    ]

    // Act
    const count = countActiveBookingsOnDay(items, '2026-01-14')

    // Assert
    expect(count).toBe(2)
  })
})

describe('countActiveBookingsInCalendarWeek', () => {
  it('counts active bookings only in the Monday–Sunday week containing the date', () => {
    // Arrange
    const items = [
      booking('monday', '2026-01-12T10:00:00Z', 'CONFIRMED'),
      booking('wednesday', '2026-01-14T10:00:00Z', 'KEY_ISSUED'),
      booking('sunday-late', '2026-01-18T22:30:00Z', 'CONFIRMED'),
      booking('previous-sunday', '2026-01-11T22:30:00Z', 'CONFIRMED'),
      booking('next-monday', '2026-01-19T08:00:00Z', 'CONFIRMED'),
      booking('cancelled-in-week', '2026-01-15T10:00:00Z', 'CANCELLED_USER'),
    ]

    // Act
    const count = countActiveBookingsInCalendarWeek(items, '2026-01-14')

    // Assert
    expect(count).toBe(3)
  })

  it('uses the selected date, not the current date', () => {
    // Arrange
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-20T12:00:00Z'))
    const items = [
      booking('target-week', '2026-01-14T10:00:00Z', 'CONFIRMED'),
      booking('current-week', '2026-02-20T10:00:00Z', 'CONFIRMED'),
    ]

    // Act
    const count = countActiveBookingsInCalendarWeek(items, '2026-01-14')

    // Assert
    expect(count).toBe(1)
  })

  it('uses the Warsaw calendar date at the Monday midnight boundary', () => {
    // Arrange
    const items = [
      booking('warsaw-monday', '2026-01-11T23:00:00Z', 'CONFIRMED'),
      booking('warsaw-previous-sunday', '2026-01-11T22:59:00Z', 'CONFIRMED'),
    ]

    // Act
    const count = countActiveBookingsInCalendarWeek(items, '2026-01-14')

    // Assert
    expect(count).toBe(1)
    expect(warsawDateOf('2026-01-11T23:00:00Z')).toBe('2026-01-12')
  })
})

describe('addDaysToIsoDate', () => {
  it('crosses month and leap-year boundaries', () => {
    // Arrange / Act / Assert
    expect(addDaysToIsoDate('2024-12-31', 1)).toBe('2025-01-01')
    expect(addDaysToIsoDate('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDaysToIsoDate('2026-01-15', -6)).toBe('2026-01-09')
  })
})

describe('warsawHourOf / warsawDateOf', () => {
  it('reads both values in the Warsaw time zone', () => {
    // Arrange / Act
    const instant = '2026-01-15T23:30:00Z'

    // Assert
    expect(warsawHourOf(instant)).toBe(0)
    expect(warsawDateOf(instant)).toBe('2026-01-16')
  })
})

describe('intervalsOverlap', () => {
  it('treats touching intervals as non-overlapping', () => {
    // Arrange / Act / Assert
    expect(intervalsOverlap('2026-01-15T10:00:00Z', '2026-01-15T11:00:00Z', '2026-01-15T11:00:00Z', '2026-01-15T12:00:00Z')).toBe(false)
    expect(intervalsOverlap('2026-01-15T10:00:00Z', '2026-01-15T11:30:00Z', '2026-01-15T11:00:00Z', '2026-01-15T12:00:00Z')).toBe(true)
  })
})

describe('overlapsAnyBusy', () => {
  it('detects a collision with any busy interval', () => {
    // Arrange
    const busy: RoomBusyInterval[] = [
      { startTime: '2026-01-15T09:00:00Z', endTime: '2026-01-15T10:00:00Z' },
      { startTime: '2026-01-15T12:00:00Z', endTime: '2026-01-15T13:00:00Z' },
    ]

    // Act / Assert
    expect(overlapsAnyBusy('2026-01-15T11:30:00Z', '2026-01-15T12:30:00Z', busy)).toBe(true)
    expect(overlapsAnyBusy('2026-01-15T10:00:00Z', '2026-01-15T11:00:00Z', busy)).toBe(false)
    expect(overlapsAnyBusy('2026-01-15T10:00:00Z', '2026-01-15T11:00:00Z', [])).toBe(false)
  })
})
