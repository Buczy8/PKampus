import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AxiosError, type AxiosResponse } from 'axios'
import type { UserProfile } from '@/api/types'
import { ProtectedRoute } from '@/components/auth/ProtectedRoute'

const state = vi.hoisted(() => ({
  token: null as string | null,
  user: null as unknown,
  error: null as unknown,
}))

vi.mock('@/lib/auth-storage', () => ({
  getAccessToken: () => state.token,
  getRefreshToken: () => null,
  getAuthSessionEpoch: () => 0,
  bumpAuthSessionEpoch: () => 1,
  setAuthTokens: vi.fn(),
  clearAuthTokens: () => {
    state.token = null
  },
}))

vi.mock('@/api/auth', () => ({
  getCurrentUser: () =>
    state.error ? Promise.reject(state.error) : Promise.resolve(state.user),
}))

function user(role: string, status = 'ACTIVE'): UserProfile {
  return {
    id: 'u1',
    email: 'resident@pk.edu.pl',
    firstName: 'Anna',
    lastName: 'Nowak',
    phoneNumber: '123456789',
    role,
    status,
    createdAt: '2026-01-01T00:00:00Z',
  }
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<div>Resident home</div>} />
            <Route path="/admin" element={<div>Admin home</div>} />
            <Route path="/superadmin" element={<div>Super home</div>} />
            <Route path="/receptionist" element={<div>Reception home</div>} />
          </Route>
          <Route element={<ProtectedRoute adminOnly />}>
            <Route path="/admin-only" element={<div>Admin area</div>} />
          </Route>
          <Route element={<ProtectedRoute superAdminOnly />}>
            <Route path="/super-only" element={<div>Super area</div>} />
          </Route>
          <Route element={<ProtectedRoute receptionistOnly />}>
            <Route path="/reception-only" element={<div>Reception area</div>} />
          </Route>
          <Route element={<ProtectedRoute allowMustChangePassword />}>
            <Route path="/change-password" element={<div>Change password</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
          <Route path="*" element={<div>Fallback</div>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  state.token = null
  state.user = null
  state.error = null
})

describe('ProtectedRoute', () => {
  it('redirects anonymous visitors to login', async () => {
    // Arrange
    renderAt('/dashboard')

    // Act / Assert
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })

  it('forces a MUST_CHANGE_PASSWORD user to the password form', async () => {
    // Arrange
    state.token = 'access-1'
    state.user = user('RESIDENT', 'MUST_CHANGE_PASSWORD')

    // Act
    renderAt('/dashboard')

    // Assert
    expect(await screen.findByText('Change password')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/change-password')
  })

  it('redirects a resident away from the admin area', async () => {
    // Arrange
    state.token = 'access-1'
    state.user = user('RESIDENT')

    // Act
    renderAt('/admin-only')

    // Assert
    expect(await screen.findByText('Resident home')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/dashboard')
  })

  it('sends a super admin on the admin route to the super admin portal', async () => {
    // Arrange
    state.token = 'access-1'
    state.user = user('SUPER_ADMIN')

    // Act
    renderAt('/admin-only')

    // Assert
    expect(await screen.findByText('Super home')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/superadmin')
  })

  it('lets a receptionist into the reception desk', async () => {
    // Arrange
    state.token = 'access-1'
    state.user = user('RECEPTIONIST')

    // Act
    renderAt('/reception-only')

    // Assert
    expect(await screen.findByText('Reception area')).toBeInTheDocument()
  })

  it('redirects to login when /me fails with 401', async () => {
    // Arrange
    state.token = 'access-1'
    state.error = new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 401,
      data: {},
    } as AxiosResponse)

    // Act
    renderAt('/dashboard')

    // Assert
    expect(await screen.findByText('Login page')).toBeInTheDocument()
  })

  it('offers a retry when /me fails for a non-auth reason', async () => {
    // Arrange
    state.token = 'access-1'
    state.error = new AxiosError('Network Error')

    // Act
    renderAt('/dashboard')

    // Assert
    expect(
      await screen.findByText(/Nie udało się wczytać sesji/),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Spróbuj ponownie' })).toBeInTheDocument()
  })
})
