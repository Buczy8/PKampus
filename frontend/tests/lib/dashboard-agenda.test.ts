import { describe, expect, it } from 'vitest'
import type { Issue, LaundryBooking, RoomBooking } from '@/api/types'
import type { ActiveLaundry, ActiveRoom, ActiveIssue } from '@/lib/dashboard-agenda'
import {
  groupDashboardAgenda,
  hasAgendaItems,
  leadingTime,
  mapLaundryBooking,
  mapOpenIssue,
  mapRoomBooking,
} from '@/lib/dashboard-agenda'

const TODAY = '2026-01-15'

function laundryBooking(status: LaundryBooking['status']): LaundryBooking {
  return {
    id: 'l1',
    machineId: 'm1',
    machineIdentifier: 'P1',
    userId: 'u1',
    startTime: '2026-01-15T17:00:00Z',
    endTime: '2026-01-15T19:00:00Z',
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

function roomBooking(status: RoomBooking['status']): RoomBooking {
  return {
    id: 'r1',
    roomId: 'room-1',
    roomName: 'Sala niebieska',
    userId: 'u1',
    startTime: '2026-01-16T17:00:00Z',
    endTime: '2026-01-16T19:00:00Z',
    participantsCount: 4,
    purpose: 'Nauka',
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

function issue(status: Issue['status'], description = 'Cieknący kran'): Issue {
  return {
    id: 'i1',
    locationLabel: 'Pokój 101',
    roomId: 'room-1',
    commonAreaName: null,
    category: 'PLUMBING',
    urgency: 'NORMAL',
    description,
    status,
    staffNotes: 'Zamówiono części',
    hasPhoto: false,
    photoUrl: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  }
}

function activeLaundry(id: string, startMs: number, bucket: ActiveLaundry['dayBucket'], deadline = ''): ActiveLaundry {
  return {
    id,
    machineName: `P${id}`,
    slotTime: '18:00 – 20:00',
    dateKey: TODAY,
    dayBucket: bucket,
    startMs,
    status: 'CONFIRMED',
    pickupDeadline: deadline,
  }
}

function activeRoom(id: string, startMs: number, bucket: ActiveRoom['dayBucket']): ActiveRoom {
  return {
    id,
    roomName: `Sala ${id}`,
    timeRange: '18:00 – 20:00',
    dateKey: TODAY,
    dayBucket: bucket,
    startMs,
    participants: 3,
    status: 'CONFIRMED',
  }
}

describe('mapLaundryBooking', () => {
  it('maps a confirmed booking with the 15-minute pickup deadline', () => {
    // Arrange
    const item = laundryBooking('CONFIRMED')

    // Act
    const mapped = mapLaundryBooking(item, TODAY)

    // Assert
    expect(mapped).toMatchObject({
      id: 'l1',
      machineName: 'P1',
      slotTime: '18:00 – 20:00',
      dateKey: '2026-01-15',
      dayBucket: 'today',
      status: 'CONFIRMED',
      pickupDeadline: '18:15',
    })
  })

  it('drops the deadline once the key is issued and ignores inactive bookings', () => {
    // Arrange
    const keyIssued = laundryBooking('KEY_ISSUED')
    const cancelled = laundryBooking('AUTO_CANCELLED_15MIN')

    // Act
    const mapped = mapLaundryBooking(keyIssued, TODAY)
    const ignored = mapLaundryBooking(cancelled, TODAY)

    // Assert
    expect(mapped?.pickupDeadline).toBe('')
    expect(ignored).toBeNull()
  })
})

describe('mapRoomBooking', () => {
  it('maps an active booking and assigns the tomorrow bucket', () => {
    // Arrange
    const item = roomBooking('CONFIRMED')

    // Act
    const mapped = mapRoomBooking(item, TODAY)

    // Assert
    expect(mapped).toMatchObject({
      roomName: 'Sala niebieska',
      participants: 4,
      dayBucket: 'tomorrow',
      status: 'CONFIRMED',
    })
  })

  it('ignores cancelled bookings', () => {
    // Arrange / Act
    const mapped = mapRoomBooking(roomBooking('CANCELLED_USER'), TODAY)

    // Assert
    expect(mapped).toBeNull()
  })
})

describe('mapOpenIssue', () => {
  it('maps open issues to Polish labels', () => {
    // Arrange / Act
    const mapped = mapOpenIssue(issue('PARTS_REQUIRED'))

    // Assert
    expect(mapped).toMatchObject({
      title: 'Cieknący kran',
      category: 'Hydraulika',
      location: 'Pokój 101',
      statusLabel: 'Wymaga części',
      lastNote: 'Zamówiono części',
    })
  })

  it('ignores resolved issues and truncates long titles', () => {
    // Arrange
    const longDescription = 'x'.repeat(90)

    // Act
    const resolved = mapOpenIssue(issue('RESOLVED'))
    const mapped = mapOpenIssue(issue('NEW', longDescription))

    // Assert
    expect(resolved).toBeNull()
    expect(mapped?.title).toBe(`${'x'.repeat(77)}…`)
  })
})

describe('groupDashboardAgenda', () => {
  it('buckets reservations, prefers a pickup deadline as hero and sorts by time', () => {
    // Arrange
    const earlyRoom = activeRoom('early', 1000, 'today')
    const lateLaundry = activeLaundry('late', 2000, 'today')
    const urgentLaundry = activeLaundry('urgent', 3000, 'today', '18:15')
    const tomorrow = activeRoom('tomorrow', 4000, 'tomorrow')
    const upcoming = activeLaundry('upcoming', 5000, 'upcoming')
    const openIssue = mapOpenIssue(issue('NEW')) as ActiveIssue
    const banner = {
      id: 'a1',
      title: 'Przerwa w wodzie',
      author: 'Administracja',
      date: '2026-01-15',
      content: 'Woda wróci o 18:00',
      isUrgent: true,
    }

    // Act
    const agenda = groupDashboardAgenda({
      laundry: [lateLaundry, urgentLaundry, upcoming],
      rooms: [earlyRoom, tomorrow],
      issues: [openIssue],
      announcement: banner,
    })

    // Assert
    expect(agenda.todayHero?.kind).toBe('laundry')
    expect(agenda.todayHero?.item.id).toBe('urgent')
    expect(agenda.todayRest.map((e) => e.item.id)).toEqual(['early', 'late'])
    expect(agenda.tomorrow.map((e) => e.item.id)).toEqual(['tomorrow'])
    expect(agenda.upcoming.map((e) => e.item.id)).toEqual(['upcoming'])
    expect(agenda.banner).toBe(banner)
    expect(agenda.openIssues).toEqual([openIssue])
  })

  it('has no hero when nothing is planned today', () => {
    // Arrange / Act
    const agenda = groupDashboardAgenda({
      laundry: [],
      rooms: [],
      issues: [],
      announcement: null,
    })

    // Assert
    expect(agenda.todayHero).toBeNull()
    expect(hasAgendaItems(agenda)).toBe(false)
  })
})

describe('leadingTime', () => {
  it('extracts the leading clock time from a range', () => {
    // Arrange / Act / Assert
    expect(leadingTime('18:00 – 20:00')).toBe('18:00')
    expect(leadingTime('brak')).toBe('brak')
  })
})
