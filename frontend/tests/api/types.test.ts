import { describe, expect, it } from 'vitest'
import {
  homePathForRole,
  isAdminRole,
  isDormAdminRole,
  isReceptionistRole,
  isSuperAdminRole,
} from '@/api/types'

describe('RBAC role helpers', () => {
  it('recognises admin roles', () => {
    // Arrange / Act / Assert
    expect(isAdminRole('DORM_ADMIN')).toBe(true)
    expect(isAdminRole('SUPER_ADMIN')).toBe(true)
    expect(isAdminRole('RESIDENT')).toBe(false)
    expect(isAdminRole(undefined)).toBe(false)
  })

  it('distinguishes dorm admin from super admin', () => {
    // Arrange / Act / Assert
    expect(isDormAdminRole('DORM_ADMIN')).toBe(true)
    expect(isDormAdminRole('SUPER_ADMIN')).toBe(false)
    expect(isSuperAdminRole('SUPER_ADMIN')).toBe(true)
    expect(isSuperAdminRole('DORM_ADMIN')).toBe(false)
  })

  it('recognises receptionists only', () => {
    // Arrange / Act / Assert
    expect(isReceptionistRole('RECEPTIONIST')).toBe(true)
    expect(isReceptionistRole('RESIDENT')).toBe(false)
    expect(isReceptionistRole(null)).toBe(false)
  })
})

describe('homePathForRole', () => {
  it('maps each role to its landing path', () => {
    // Arrange / Act / Assert
    expect(homePathForRole('SUPER_ADMIN')).toBe('/superadmin')
    expect(homePathForRole('DORM_ADMIN')).toBe('/admin')
    expect(homePathForRole('RECEPTIONIST')).toBe('/receptionist')
    expect(homePathForRole('RESIDENT')).toBe('/dashboard')
    expect(homePathForRole(undefined)).toBe('/dashboard')
  })
})
