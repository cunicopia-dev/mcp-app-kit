import { expect, test, type Frame, type Page } from '@playwright/test'

// The dev host runs the app two ways: the live dev page (same origin, HMR), and strict mode
// (the built single file in an opaque-origin srcdoc frame, as Claude and ChatGPT run it).
// Both must render a tool result, make app-to-server calls, follow the theme and size the frame.
for (const strict of [false, true]) {
  test.describe(strict ? 'strict sandbox' : 'dev mode', () => {
    test('roll, roll again, switch theme, frame fits its content', async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`/__mcp/host?strict=${strict ? 1 : 0}`)

      // The tool picker lists the server's tools (the dev host started the example over stdio).
      await expect(page.locator('#tool option[value="roll_dice"]')).toHaveCount(1)
      await page.selectOption('#tool', 'roll_dice')
      await page.fill('#targs', '{"sides":6,"count":3}')

      if (strict) {
        // The built file, with scripts allowed and no same-origin: an opaque origin.
        await expect(page.locator('#f')).toHaveAttribute('sandbox', 'allow-scripts')
        await expect(page.locator('#f')).toHaveAttribute('srcdoc', /window\.McpApp/)
      }
      const app = page.frameLocator('#f')
      // Wait for the app to finish its handshake before running the tool.
      await expect(app.locator('.mute')).toHaveText(/Waiting for a roll/)
      await page.click('#trun')

      // The host sent the tool input and result; the app drew three dice.
      await expect(app.locator('.die')).toHaveCount(3)
      const total = Number(await app.locator('.total').textContent())
      const dice = (await app.locator('.die').allTextContents()).map(Number)
      expect(dice.reduce((a, b) => a + b, 0)).toBe(total)
      await expect(page.locator('#calls')).toContainText('roll_dice')

      // "Roll again" is an app-to-server call: the app asks the host, the host asks the server.
      await app.getByRole('button', { name: 'Roll again' }).click()
      await expect(page.locator('#calls')).toContainText(/reroll .* ok/)
      await expect(app.locator('.die')).toHaveCount(3)

      // Theme: the host's notification reaches the page and the base stylesheet follows it.
      const frame = await appFrame(page)
      const bg = () => frame.evaluate(() => getComputedStyle(document.querySelector('.die')!).backgroundColor)
      const lightBg = await bg()
      await page.selectOption('#theme', 'dark')
      await expect(app.locator('html')).toHaveAttribute('data-theme', 'dark')
      await expect.poll(bg).not.toBe(lightBg)
      expect(await frame.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')

      // Size: the frame is as tall as the page inside it, so there is no scrollbar.
      await expect.poll(async () => {
        const frameHeight = await page.locator('#f').evaluate((el) => el.getBoundingClientRect().height)
        const content = await frame.evaluate(() => ({ scroll: document.documentElement.scrollHeight, client: document.documentElement.clientHeight }))
        return { fits: Math.abs(frameHeight - content.scroll) <= 1, noScrollbar: content.scroll <= content.client }
      }).toEqual({ fits: true, noScrollbar: true })

      // Nothing went wrong inside the frame or on the host page.
      await expect(page.locator('#diag .bad')).toHaveCount(0)
      expect(errors).toEqual([])
    })
  })
}

test('presets: save arguments for a tool and pick them again', async ({ page }) => {
  await page.goto('/__mcp/host')
  await expect(page.locator('#tool option[value="roll_dice"]')).toHaveCount(1)
  await page.selectOption('#tool', 'roll_dice')
  await page.fill('#targs', '{"sides":20,"count":1}')
  page.once('dialog', (d) => d.accept('d20'))
  await page.click('#psave')
  await page.fill('#targs', '{}')
  await page.selectOption('#preset', 'd20')
  await expect(page.locator('#targs')).toHaveValue('{"sides":20,"count":1}')
  // Presets and the last arguments survive a reload.
  await page.reload()
  await expect(page.locator('#tool')).toHaveValue('roll_dice')
  await expect(page.locator('#preset option[value="d20"]')).toHaveCount(1)
})

async function appFrame(page: Page): Promise<Frame> {
  const frame = await (await page.locator('#f').elementHandle())!.contentFrame()
  if (!frame) throw new Error('no app frame')
  return frame
}
