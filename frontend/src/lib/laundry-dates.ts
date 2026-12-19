import type { LaundryBooking, RoomBusyInterval } from '@/api/types'

const WARSAW = 'Europe/Warsaw'

/** Calendar date YYYY-MM-DD in Europe/Warsaw. */
export function warsawDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WARSAW,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function addCalendarDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d + days))
  const yyyy = utc.getUTCFullYear()
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(utc.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/** Next `count` calendar days starting today (Warsaw), as YYYY-MM-DD. */
export function warsawDayRange(count: number): string[] {
  const result: string[] = [warsawDateString()]
  while (result.length < count) {
    result.push(addCalendarDays(result[result.length - 1], 1))
  }
  return result
}

export function formatWarsawTimeRange(startIso: string, endIso: string): string {
  const timeFmt = new Intl.DateTimeFormat('pl-PL', {
    timeZone: WARSAW,
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${timeFmt.format(new Date(startIso))} – ${timeFmt.format(new Date(endIso))}`
}

export function formatWarsawDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: WARSAW,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function formatDayChipLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12))
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(utcNoon)
}

function warsawMidnightInstant(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number)
  const asIfUtcMidnight = Date.UTC(y, m - 1, d, 0, 0, 0)
  const shown = new Intl.DateTimeFormat('en-US', {
    timeZone: WARSAW,
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(asIfUtcMidnight))
  const sh = Number(shown.find((p) => p.type === 'hour')?.value)
  const sm = Number(shown.find((p) => p.type === 'minute')?.value)
  return new Date(asIfUtcMidnight - (sh * 60 + sm) * 60 * 1000)
}

/** Convert Europe/Warsaw calendar date + HH:mm to an Instant ISO string. */
export function warsawLocalDateTimeToIso(isoDate: string, hhMm: string): string {
  const [hh, mm] = hhMm.split(':').map(Number)
  const midnight = warsawMidnightInstant(isoDate)
  return new Date(midnight.getTime() + (hh * 60 + mm) * 60_000).toISOString()
}

/** Add calendar days to a YYYY-MM-DD string (UTC calendar arithmetic). */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  return addCalendarDays(isoDate, days)
}

export interface CalendarWeekRange {
  startDate: string
  endDate: string
}

/** Monday–Sunday calendar week containing the given Warsaw date (YYYY-MM-DD). */
export function calendarWeekRange(isoDate: string): CalendarWeekRange {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  const daysSinceMonday = (dayOfWeek + 6) % 7
  const startDate = addCalendarDays(isoDate, -daysSinceMonday)
  const endDate = addCalendarDays(startDate, 6)
  return { startDate, endDate }
}

function isActiveBooking(booking: LaundryBooking): boolean {
  return booking.status === 'CONFIRMED' || booking.status === 'KEY_ISSUED'
}

/** Active bookings starting on the given Warsaw calendar day. */
export function countActiveBookingsOnDay(
  bookings: LaundryBooking[],
  isoDate: string,
): number {
  return bookings.filter(
    (b) => isActiveBooking(b) && warsawDateOf(b.startTime) === isoDate,
  ).length
}

/** Active bookings starting in the Monday–Sunday calendar week containing isoDate. */
export function countActiveBookingsInCalendarWeek(
  bookings: LaundryBooking[],
  isoDate: string,
): number {
  const { startDate, endDate } = calendarWeekRange(isoDate)
  return bookings.filter((b) => {
    if (!isActiveBooking(b)) return false
    const bookingDate = warsawDateOf(b.startTime)
    return bookingDate >= startDate && bookingDate <= endDate
  }).length
}

export function isBookingCancellable(
  booking: LaundryBooking,
  now = new Date(),
): boolean {
  return booking.status === 'CONFIRMED' && new Date(booking.startTime) > now
}

/** Warsaw wall-clock hour (0–23) of an Instant ISO string. */
export function warsawHourOf(iso: string): number {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: WARSAW,
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso)).find((p) => p.type === 'hour')?.value
  return Number(hour)
}

/** Warsaw calendar date YYYY-MM-DD of an Instant ISO string. */
export function warsawDateOf(iso: string): string {
  return warsawDateString(new Date(iso))
}

export function intervalsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  const as = new Date(aStart).getTime()
  const ae = new Date(aEnd).getTime()
  const bs = new Date(bStart).getTime()
  const be = new Date(bEnd).getTime()
  return as < be && ae > bs
}

export function overlapsAnyBusy(
  startIso: string,
  endIso: string,
  busy: RoomBusyInterval[],
): boolean {
  return busy.some((b) => intervalsOverlap(startIso, endIso, b.startTime, b.endTime))
}
