import { describe, expect, it } from 'vitest'
import { validateNewPassword } from '@/components/auth/ChangePasswordFields'

describe('validateNewPassword', () => {
  it('requires a new password', () => {
    // Arrange / Act / Assert
    expect(validateNewPassword('', '')).toBe('Podaj nowe hasło')
  })

  it('rejects a password that misses the policy rules', () => {
    // Arrange / Act / Assert
    expect(validateNewPassword('short', 'short')).toBe(
      'Hasło: min. 8 znaków, wielka litera, cyfra i znak specjalny',
    )
    expect(validateNewPassword('password1!', 'password1!')).toBe(
      'Hasło: min. 8 znaków, wielka litera, cyfra i znak specjalny',
    )
    expect(validateNewPassword('Password!', 'Password!')).toBe(
      'Hasło: min. 8 znaków, wielka litera, cyfra i znak specjalny',
    )
    expect(validateNewPassword('Password1', 'Password1')).toBe(
      'Hasło: min. 8 znaków, wielka litera, cyfra i znak specjalny',
    )
  })

  it('rejects a confirmation that does not match', () => {
    // Arrange / Act / Assert
    expect(validateNewPassword('Haslo1!x', 'Haslo1!y')).toBe('Hasła nie są zgodne')
  })

  it('accepts a matching password that satisfies the policy', () => {
    // Arrange / Act / Assert
    expect(validateNewPassword('Haslo1!x', 'Haslo1!x')).toBeUndefined()
  })
})
