import { expect, test } from './test.ts'

test.describe('appearance', () => {
  test.use({ colorScheme: 'light' })

  test('the dark colours can be chosen, stay after a reload and follow the device on "System"', async ({ page }) => {
    const root = page.locator('html')
    const choice = (name: string) => page.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name })
    const background = () => page.evaluate('getComputedStyle(document.body).backgroundColor')

    await page.goto('/settings')
    await expect(choice('System')).toBeChecked()
    await expect(root).not.toHaveClass(/dark/)
    const light = await background()

    await choice('Dark').click()
    await expect(choice('Dark')).toBeChecked()
    await expect(root).toHaveClass(/dark/)
    expect(await background()).not.toBe(light)

    await page.reload()
    await expect(choice('Dark')).toBeChecked()
    await expect(root).toHaveClass(/dark/)

    // "System" follows the device, also when the device changes while the page is open.
    await choice('System').click()
    await expect(root).not.toHaveClass(/dark/)
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(root).toHaveClass(/dark/)
    await choice('Light').click()
    await expect(root).not.toHaveClass(/dark/)
    expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
  })

  test('a dark page is dark before the app has loaded', async ({ page }) => {
    await page.goto('/settings')
    await page.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name: 'Dark' }).click()

    // Without the app's scripts only the page itself can have set the colours.
    await page.route('**/assets/**', (route) => route.abort())
    await page.reload()
    await expect(page.locator('html')).toHaveClass(/dark/)
  })
})
