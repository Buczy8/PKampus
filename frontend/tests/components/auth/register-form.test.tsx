import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { RegisterForm } from '@/components/auth/register-form'

const mocks = vi.hoisted(() => ({
  registerResident: vi.fn(),
  getDormitories: vi.fn(),
}))

vi.mock('@/api/auth', () => ({ registerResident: mocks.registerResident }))
vi.mock('@/api/dormitories', () => ({ getDormitories: mocks.getDormitories }))

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <RegisterForm />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('First name'), 'Anna')
  await user.type(screen.getByLabelText('Last name'), 'Nowak')
  await user.type(screen.getByLabelText('Email'), '  anna@pk.edu.pl  ')
  await user.type(screen.getByLabelText('Password'), 'Haslo1!x')
  await user.type(screen.getByLabelText('Phone number'), '+48123456789')
  await user.click(screen.getByRole('combobox', { name: 'Dormitory' }))
  await user.click(await screen.findByRole('option', { name: 'DS-1 Rumcajs' }))
  await user.type(screen.getByLabelText('Declared room number'), '101')
  await user.upload(
    screen.getByLabelText('Photo'),
    new File(['photo'], 'anna.jpg', { type: 'image/jpeg' }),
  )
}

beforeEach(() => {
  mocks.registerResident.mockReset()
  mocks.getDormitories.mockReset()
  mocks.getDormitories.mockResolvedValue([
    {
      id: 'dorm-1',
      name: 'DS-1 Rumcajs',
      code: 'DS-1',
      address: 'ul. Przykładowa 1',
      floorsCount: 5,
    },
  ])
})

describe('RegisterForm validation', () => {
  it('blocks an empty submit and lists the required fields', async () => {
    // Arrange
    const user = userEvent.setup()
    renderForm()

    // Act
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    // Assert
    expect(screen.getByText('First name is required')).toBeInTheDocument()
    expect(screen.getByText('Last name is required')).toBeInTheDocument()
    expect(screen.getByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Password is required')).toBeInTheDocument()
    expect(screen.getByText('Phone number is required')).toBeInTheDocument()
    expect(screen.getByText('Dormitory is required')).toBeInTheDocument()
    expect(screen.getByText('Declared room number is required')).toBeInTheDocument()
    expect(screen.getByText('Photo is required')).toBeInTheDocument()
    expect(mocks.registerResident).not.toHaveBeenCalled()
  })

  it('rejects a weak password and a malformed phone number', async () => {
    // Arrange
    const user = userEvent.setup()
    renderForm()

    // Act
    await user.type(screen.getByLabelText('First name'), 'Anna')
    await user.type(screen.getByLabelText('Last name'), 'Nowak')
    await user.type(screen.getByLabelText('Email'), 'anna@pk.edu.pl')
    await user.type(screen.getByLabelText('Password'), 'password')
    await user.type(screen.getByLabelText('Phone number'), '123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    // Assert
    expect(
      screen.getByText(
        'Password must be at least 8 characters and contain an uppercase letter, a digit, and a special character',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Phone number must contain between 9 and 15 digits (optional + prefix)'),
    ).toBeInTheDocument()
    expect(mocks.registerResident).not.toHaveBeenCalled()
  })
})

describe('RegisterForm success flow', () => {
  it('submits trimmed resident data with the selected photo', async () => {
    // Arrange
    const user = userEvent.setup()
    mocks.registerResident.mockResolvedValue({
      message: 'Registration successful. Check your email to activate the account.',
      email: 'anna@pk.edu.pl',
    })
    renderForm()
    await screen.findByRole('combobox', { name: 'Dormitory' })

    // Act
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    // Assert
    expect(
      await screen.findByText('Registration successful. Check your email to activate the account.'),
    ).toBeInTheDocument()
    expect(mocks.registerResident).toHaveBeenCalledTimes(1)
    expect(mocks.registerResident.mock.calls[0][0]).toEqual({
      email: 'anna@pk.edu.pl',
      password: 'Haslo1!x',
      firstName: 'Anna',
      lastName: 'Nowak',
      phoneNumber: '+48123456789',
      dormitoryId: 'dorm-1',
      declaredRoomNumber: '101',
    })
    expect(mocks.registerResident.mock.calls[0][1]).toBeInstanceOf(File)
  })

  it('shows the backend message when registration fails', async () => {
    // Arrange
    const user = userEvent.setup()
    mocks.registerResident.mockRejectedValue(new Error('Email already registered'))
    renderForm()
    await screen.findByRole('combobox', { name: 'Dormitory' })

    // Act
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    // Assert
    expect(await screen.findByText('Email already registered')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument()
  })
})
