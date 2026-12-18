import { expect, test } from '@playwright/test'
import { stubApi, testAuth, testUser } from './api-stub'

test('anonymous visitor is redirected to the login page', async ({ page }) => {
  // Arrange
  await stubApi(page)

  // Act
  await page.goto('/dashboard')

  // Assert
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText('Login to your account', { exact: true })).toBeVisible()
})

test('login form blocks an empty submit', async ({ page }) => {
  // Arrange
  await stubApi(page)
  await page.goto('/login')

  // Act
  await page.getByRole('button', { name: 'Login' }).click()

  // Assert
  await expect(page.getByText('Email is required')).toBeVisible()
  await expect(page.getByText('Password is required')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})

test('a backend rejection is shown on the form', async ({ page }) => {
  // Arrange
  await stubApi(page, {
    '/auth/login': { status: 401, message: 'Nieprawidłowe hasło' },
  })
  await page.goto('/login')

  // Act
  await page.getByLabel('Email').fill('anna@pk.edu.pl')
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Login' }).click()

  // Assert
  await expect(page.getByText('Nieprawidłowe hasło')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})

test('a resident lands on the dashboard with an empty agenda', async ({ page }) => {
  // Arrange
  const user = testUser()
  await stubApi(page, {
    '/auth/login': { data: testAuth(user) },
    '/auth/me': { data: user },
    '/events/banner': { data: null },
  })
  await page.goto('/login')

  // Act
  await page.getByLabel('Email').fill('anna@pk.edu.pl')
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Login' }).click()

  // Assert
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Brak aktywnych spraw' })).toBeVisible()
})

test('a user with a temporary password is sent to the change-password form', async ({ page }) => {
  // Arrange
  const user = testUser('RESIDENT', 'MUST_CHANGE_PASSWORD')
  await stubApi(page, {
    '/auth/login': { data: testAuth(user) },
    '/auth/me': { data: user },
    '/events/banner': { data: null },
  })
  await page.goto('/login')

  // Act
  await page.getByLabel('Email').fill('anna@pk.edu.pl')
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Login' }).click()

  // Assert
  await expect(page).toHaveURL(/\/change-password$/)
})

test('a resident awaiting approval is sent to the pending page', async ({ page }) => {
  // Arrange
  await stubApi(page, {
    '/auth/login': { status: 403, message: 'Awaiting residency approval' },
  })
  await page.goto('/login')

  // Act
  await page.getByLabel('Email').fill('anna@pk.edu.pl')
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Login' }).click()

  // Assert
  await expect(page).toHaveURL(/\/pending-approval$/)
})
