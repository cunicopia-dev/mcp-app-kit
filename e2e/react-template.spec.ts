import { expect, test } from '@playwright/test'

// The React template, straight from templates/react, with no server: mock tools answer.
// Covers useMcpApp, useToolResult, useCall and useHostTheme in a real browser.
const BASE = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 5199) + 1}`

for (const strict of [false, true]) {
  test(`react template in mock mode (${strict ? 'strict sandbox' : 'dev mode'})`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${BASE}/__mcp/host?strict=${strict ? 1 : 0}`)
    await expect(page.locator('#srv')).toContainText('2 mock tools')
    await expect(page.locator('#tool option[value="get_greeting"]')).toHaveText(/\[mock\]/)

    const app = page.frameLocator('#f')
    await expect(app.getByText('Waiting for a tool result')).toBeVisible()

    // useToolResult: the result the host sent.
    await page.selectOption('#tool', 'get_greeting')
    await page.click('#trun')
    await expect(app.locator('.big')).toHaveText('Hello, world!')

    // useCall: the app calls a mock tool through the host.
    await app.getByLabel('Name').fill('Ada')
    await app.getByRole('button', { name: 'Greet' }).click()
    await expect(app.locator('.big')).toHaveText('Hello, Ada!')
    await expect(page.locator('#calls')).toContainText(/greet .*Ada.* ok/)

    // useHostTheme follows the host.
    await expect(app.getByText('Theme: light')).toBeVisible()
    await page.selectOption('#theme', 'dark')
    await expect(app.getByText('Theme: dark')).toBeVisible()

    await expect(page.locator('#diag .bad')).toHaveCount(0)
    expect(errors).toEqual([])
  })
}
