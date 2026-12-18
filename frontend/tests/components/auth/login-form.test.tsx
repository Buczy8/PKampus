import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AxiosError, type AxiosResponse } from 'axios'
import type { AuthResponse, UserProfile } from '@/api/types'
import { LoginForm } from '@/components/auth/login-form'

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  setAuthTokens: vi.fn(),
}))

vi.mock('@/api/auth', () => ({ login: mocks.login }))
vi.mock('@/lib/auth-storage', () => ({
  getAccessToken: () => null,
  getRefreshToken: () => null,
  getAuthSessionEpoch: () => 0,
  bumpAuthSessionEpoch: () => 1,
  setAuthTokens: mocks.setAuthTokens,
  clearAuthTokens: vi.fn(),
}))

function makeUser(role: string, status = 'ACTIVE'): UserProfile {
  return {
    id: 'u1',
    email: 'anna@pk.edu.pl',
    firstName: 'Anna',
    lastName: 'Nowak',
    phoneNumber: '123456789',
    role,
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

function authResponse(profile: UserProfile): AuthResponse {
  return {
    token: 'access-1',
    tokenType: 'Bearer',
    expiresInSeconds: 900,
    refreshToken: 'refresh-1',
    refreshExpiresInSeconds: 604800,
    user: profile,
  }
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginForm />} />
          <Route path="/dashboard" element={<div>Resident home</div>} />
          <Route path="/admin" element={<div>Admin home</div>} />
          <Route path="/change-password" element={<div>Change password</div>} />
          <Route path="/pending-approval" element={<div>Pending approval</div>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function submit(userEventReturn: ReturnType<typeof userEvent.setup>, email: string, password: string) {
  await userEventReturn.type(screen.getByLabelText('Email'), email)
  await userEventReturn.type(screen.getByLabelText('Password'), password)
  await userEventReturn.click(screen.getByRole('button', { name: 'Login' }))
}

beforeEach(() => {
  mocks.login.mockReset()
  mocks.setAuthTokens.mockReset()
})

describe('LoginForm validation', () => {
  it('blocks submit and explains both missing fields', async () => {
    // Arrange
    const user = userEvent.setup()
    renderForm()

    // Act
    await user.click(screen.getByRole('button', { name: 'Login' }))

    // Assert
    expect(screen.getByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Password is required')).toBeInTheDocument()
    expect(mocks.login).not.toHaveBeenCalled()
  })

  it('rejects a malformed email', async () => {
    // Arrange
    const user = userEvent.setup()
    renderForm()

    // Act
    await submit(user, 'not-an-email', 'password123')

    // Assert
    expect(screen.getByText('Invalid email address format')).toBeInTheDocument()
    expect(mocks.login).not.toHaveBeenCalled()
  })
})

describe('LoginForm success flow', () => {
  it('stores tokens and lands on the role home page', async () => {
    // Arrange
    const user = userEvent.setup()
    mocks.login.mockResolvedValue(authResponse(makeUser('RESIDENT')))
    renderForm()

    // Act
    await submit(user, '  anna@pk.edu.pl  ', 'password123')

    // Assert
    expect(await screen.findByText('Resident home')).toBeInTheDocument()
    expect(mocks.setAuthTokens).toHaveBeenCalledWith('access-1', 'refresh-1')
    expect(mocks.login).toHaveBeenCalledWith({
      email: 'anna@pk.edu.pl',
      password: 'password123',
    })
    expect(screen.getByTestId('location')).toHaveTextContent('/dashboard')
  })

  it('routes a MUST_CHANGE_PASSWORD user to the forced form', async () => {
    // Arrange
    const user = userEvent.setup()
    mocks.login.mockResolvedValue(authResponse(makeUser('RESIDENT', 'MUST_CHANGE_PASSWORD')))
    renderForm()

    // Act
    await submit(user, 'anna@pk.edu.pl', 'password123')

    // Assert
    expect(await screen.findByText('Change password')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/change-password')
  })
})

describe('LoginForm error flow', () => {
  it('redirects a pending resident to the approval page', async () => {
    // Arrange
    const user = userEvent.setup()
    mocks.login.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 403,
        data: {
          success: false,
          message: 'Awaiting residency approval',
          data: null,
          timestamp: '2026-01-15T00:00:00Z',
        },
      } as AxiosResponse),
    )
    renderForm()

    // Act
    await submit(user, 'anna@pk.edu.pl', 'password123')

    // Assert
    expect(await screen.findByText('Pending approval')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/pending-approval')
  })

  it('shows the backend message for other failures', async () => {
    // Arrange
    const user = userEvent.setup()
    mocks.login.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 401,
        data: {
          success: false,
          message: 'Nieprawidłowe hasło',
          data: null,
          timestamp: '2026-01-15T00:00:00Z',
        },
      } as AxiosResponse),
    )
    renderForm()

    // Act
    await submit(user, 'anna@pk.edu.pl', 'wrong-password')

    // Assert
    expect(await screen.findByText('Nieprawidłowe hasło')).toBeInTheDocument()
    expect(mocks.setAuthTokens).not.toHaveBeenCalled()
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })
})
