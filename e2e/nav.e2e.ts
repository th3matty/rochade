import { expect, test } from './test.ts'

test('Training is reached through Repertoire, and Settings sits beside Sign out', async ({ page }, testInfo) => {
  await page.goto('/')
  const header = page.getByRole('banner')

  if (testInfo.project.name === 'desktop') {
    await expect(header.getByRole('link', { name: 'Training' })).toHaveCount(0)
    await header.getByRole('button', { name: 'Repertoire' }).click()
    await expect(page.getByRole('menuitem', { name: 'Repertoires' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Training' }).click()
  } else {
    // The narrow window folds the pages into a menu; the two sit under their heading there.
    await header.getByRole('button', { name: 'Menu' }).click()
    const group = header.getByRole('group', { name: 'Repertoire' })
    await expect(group.getByRole('link', { name: 'Repertoires' })).toBeVisible()
    await group.getByRole('link', { name: 'Training' }).click()
  }
  await expect(page).toHaveURL(/\/train$/)
  await expect(page.getByRole('heading', { name: 'Training' })).toBeVisible()

  if (testInfo.project.name === 'desktop') {
    await header.getByRole('button', { name: 'Repertoire' }).click()
    await page.getByRole('menuitem', { name: 'Repertoires' }).click()
    await expect(page).toHaveURL(/\/repertoire$/)
  } else {
    await header.getByRole('button', { name: 'Menu' }).click()
  }

  // The language is chosen on the Settings page now, not in the header.
  await expect(header.getByRole('button', { name: 'Deutsch' })).toHaveCount(0)
  await expect(header.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await header.getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
})

test('the language is switched on the Settings page and stays after a reload', async ({ page }) => {
  // Each language is a file of its own; only the one in use is downloaded.
  const texts: string[] = []
  page.on('request', (request) => {
    const language = new URL(request.url()).pathname.match(/^\/assets\/(de|en)-/)?.[1]
    if (language) texts.push(language)
  })
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  const english = page.getByRole('switch', { name: 'Use English' })
  await expect(english).toBeChecked()
  expect(texts).toEqual(['en'])

  await english.click()
  await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible()
  expect(texts).toEqual(['en', 'de'])
  await expect(page.getByRole('switch', { name: 'Englisch verwenden' })).not.toBeChecked()

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible()
  await page.getByRole('switch', { name: 'Englisch verwenden' }).click()
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
})
