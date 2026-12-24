import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'

/** Her cihaz ayrı bir tarayıcı profilidir; aralarında yalnız eşitleme sunucusu vardır. */
async function device(browser: Browser, info: TestInfo) {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL } = info.project.use
  const context = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()) })
  return { page, context, errors }
}
async function buy(page: Page, code: string) {
  await page.goto('./#/islemler')
  await page.getByRole('button', { name: 'Yeni işlem' }).click()
  const d = page.getByRole('dialog')
  await d.getByLabel('Tarih').fill('2026-10-05')
  await d.getByLabel('Ürün').selectOption('new')
  await d.getByLabel('Kod').fill(code)
  const account = d.getByLabel('Yeni hesabın adı')
  if (await account.isVisible()) await account.fill('Kasa')
  await d.getByLabel('Adet').fill('10')
  await d.getByLabel('Birim fiyat').fill('100')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(d).toBeHidden()
  await expect(page.getByText(code).first()).toBeVisible()
}
async function join(page: Page, code: string) {
  await page.goto('./#/ayarlar')
  await page.getByRole('button', { name: 'Koda bağlan' }).click()
  await page.getByLabel('Eşitleme kodu').fill(code)
  await page.getByRole('button', { name: /^Bağlan/ }).click()
}

test('üç cihaz anında eşitlenir; internetsiz yazılan sonradan geçer', async ({ browser }, info) => {
  test.slow()
  const [ipad, iphone, mac] = await Promise.all([device(browser, info), device(browser, info), device(browser, info)])
  await buy(ipad.page, 'BIR')
  await ipad.page.goto('./#/ayarlar')
  await ipad.page.getByRole('button', { name: 'Bu cihazdan başlat' }).click()
  const code = await ipad.page.getByTestId('sync-code').innerText()
  await ipad.page.screenshot({ path: info.outputPath('kod.png') })
  await ipad.page.keyboard.press('Escape')
  await expect(ipad.page.getByText(/^Güncel(,|$)/)).toBeVisible()

  await join(iphone.page, code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'))
  await expect(iphone.page.getByText('eksik ya da yanlış')).toBeVisible()
  await iphone.page.getByLabel('Eşitleme kodu').fill(code)
  await iphone.page.getByRole('button', { name: 'Bağlan', exact: true }).click()
  await join(mac.page, code)
  for (const { page } of [iphone, mac]) {
    await expect(page.getByText(/^Güncel(,|$)/)).toBeVisible()
    await page.goto('./#/islemler')
    await expect(page.getByText('BIR').first()).toBeVisible()
  }
  await iphone.page.goto('./#/ayarlar')
  await iphone.page.screenshot({ path: info.outputPath('ayarlar.png'), fullPage: true })
  expect(await iphone.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  await ipad.page.goto('./#/islemler')
  const from = Date.now()
  await buy(iphone.page, 'IKI')
  for (const { page } of [ipad, mac]) await expect(page.getByText('IKI').first()).toBeVisible()
  info.annotations.push({ type: 'gecikme', description: `${Date.now() - from} ms, form doldurma dahil` })

  await mac.context.setOffline(true)
  await buy(mac.page, 'UC')
  await buy(ipad.page, 'DORT')
  await expect(iphone.page.getByText('DORT').first()).toBeVisible()
  await expect(iphone.page.getByText('UC', { exact: true })).toHaveCount(0)
  await mac.context.setOffline(false)
  for (const { page } of [ipad, iphone, mac]) for (const c of ['BIR', 'IKI', 'UC', 'DORT']) await expect(page.getByText(c).first()).toBeVisible({ timeout: 15_000 })

  // Bağlantıyı kesen cihazın sildikleri diğerlerinden silinmez.
  await mac.page.goto('./#/ayarlar')
  await mac.page.getByRole('button', { name: 'Sil', exact: true }).last().click()
  await mac.page.getByRole('button', { name: 'Hepsini sil' }).click()
  await expect(mac.page.getByRole('button', { name: 'Koda bağlan' })).toBeVisible()
  await buy(ipad.page, 'BES')
  await expect(iphone.page.getByText('BES').first()).toBeVisible()
  await expect(iphone.page.getByText('BIR').first()).toBeVisible()
  // Çevrimiçi kopya silinince diğer cihaz kayıtlarını kaybetmez, durumu görür.
  await ipad.page.goto('./#/ayarlar')
  await ipad.page.getByRole('button', { name: 'Kes', exact: true }).click()
  await ipad.page.getByRole('checkbox').check()
  await ipad.page.getByRole('button', { name: 'Bağlantıyı kes' }).click()
  await expect(ipad.page.getByRole('button', { name: 'Koda bağlan' })).toBeVisible()
  await expect(iphone.page.getByText('Cihazlar eşitlenemiyor')).toBeVisible()
  await expect(iphone.page.getByText('BES').first()).toBeVisible()
  expect([...ipad.errors, ...iphone.errors, ...mac.errors]).toEqual([])
  await Promise.all([ipad, iphone, mac].map(d => d.context.close()))
})
