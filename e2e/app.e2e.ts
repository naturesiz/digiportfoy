import { expect, test, type Page } from '@playwright/test'

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Ana menü' }).filter({ visible: true }).getByRole('link', { name }).click()
const demo = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Örnek veriyle gez' }).click()
  await expect(page.getByText('Toplam portföy')).toBeVisible()
}

test('ekranlar taşmadan açılır, hata vermez', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await demo(page)
  for (const name of ['Bugün', 'Varlıklar', 'İşlemler', 'Ay Kapanışı', 'Analiz']) {
    await nav(page, name)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true })
  }
  for (const name of ['Bütçe', 'Skor', 'Risk', 'Emeklilik', 'Simülasyon', 'Ev', 'Kredi', 'Harcama']) {
    await page.getByRole('navigation', { name: 'Analiz sayfaları' }).getByRole('link', { name, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
    await expect(page.locator('.empty')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true })
  }
  await nav(page, 'Ay Kapanışı')
  await page.locator('.cell-link').first().click()
  await expect(page.getByRole('heading', { name: /önceki aya göre/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath('Editor.png'), fullPage: true })
  await page.goto('/#/ayarlar')
  await expect(page.getByRole('heading', { level: 1, name: 'Ayarlar' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('Ayarlar.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('alış yazılır, ay kapatılır, kâr hem dolar hem TL çıkar', async ({ page }) => {
  await page.goto('/#/islemler')
  await page.getByRole('button', { name: 'Yeni işlem' }).click()
  const d = page.getByRole('dialog')
  await d.getByLabel('Tarih').fill('2026-10-05')
  await d.getByLabel('Kod').fill('ALTIN')
  await d.getByLabel('Yeni hesabın adı').fill('Kasa')
  await d.getByLabel('Adet').fill('10')
  await d.getByLabel('Birim fiyat').fill('100')
  await d.getByLabel('O günkü USD/TL kuru').fill('40')
  await expect(d.getByText('1.000,00 $')).toBeVisible()
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(d).toBeHidden()

  await page.goto('/#/kapanis/2026-10')
  await page.getByLabel('Kasa açılış').fill('0')
  await page.getByLabel('Kasa katkı').fill('1.000')
  await page.getByLabel('Kasa ay sonu değeri').fill('1.050,5')
  await page.getByLabel('Ay sonu USD/TL kuru').fill('42')
  await page.getByLabel('ALTIN ay sonu fiyatı').fill('105')
  const row = page.getByRole('row').filter({ hasText: 'ALTIN' })
  await expect(row.getByText('+50 $').first()).toBeVisible()
  await page.getByRole('button', { name: 'TL' }).click()
  // 1050 × 42 − 1000 × 40
  await expect(row.getByText('+4.100 ₺').first()).toBeVisible()
  // Yarım kalan kapanış, uygulama yeniden açılınca yerindedir.
  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByLabel('Kasa ay sonu değeri')).toHaveValue('1.050,5')
  await page.getByRole('button', { name: 'Ayı kapat' }).click()
  await expect(page.getByRole('link', { name: 'Ekim 2026' })).toBeVisible()
  // Para birimi bütün uygulamada geçerlidir.
  await expect(page.getByRole('row').filter({ hasText: 'Ekim 2026' })).toContainText('₺')
  await page.getByRole('button', { name: 'Dolar', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Ekim 2026' })).toContainText('+51 $')
})

test('şifreli yedek alınır, silinen kayıtlar geri gelir', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  await demo(page)
  await page.goto('/#/ayarlar')
  await page.getByRole('button', { name: 'Yedek al' }).click()
  await page.getByLabel('Parola', { exact: true }).fill('deneme-parolasi')
  await page.getByLabel('Parola, yeniden').fill('deneme-parolasi')
  await page.getByRole('button', { name: 'Yedeği hazırla' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Yedeği kaydet' }).click()])
  const path = await download.path()
  await page.getByRole('button', { name: 'Sil', exact: true }).last().click()
  await page.getByRole('button', { name: 'Hepsini sil' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByRole('button', { name: 'Dosya seç' }).click()
  await page.getByLabel('Yedek dosyası').setInputFiles(path)
  await page.getByLabel('Parola').fill('deneme-parolasi')
  await page.getByRole('button', { name: 'Yedeği aç' }).click()
  await expect(page.getByText('18 ay, 9 işlem')).toBeVisible()
  await page.getByRole('button', { name: 'Geri yükle' }).click()
  await nav(page, 'Bugün')
  await expect(page.getByText('Toplam portföy')).toBeVisible()
})

test('getiri dönemleri ve iki skor görünür', async ({ page }) => {
  await demo(page)
  await expect(page.getByText('Son 12 ay', { exact: true })).toBeVisible()
  await nav(page, 'Analiz')
  const xirr = page.getByRole('row').filter({ hasText: 'Paranın yıllık getirisi' })
  await expect(xirr.getByRole('cell').nth(1)).toHaveText(/^[+−-]?[\d.,]+%$/)
  await expect(page.getByText(/ABD enflasyonu/).last()).toBeVisible()
  await page.getByRole('link', { name: 'Skor', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mevcut skor' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Yeni skor (v6)' })).toBeVisible()
})

test('plan varsayımları değiştirilir, kredi eklenir', async ({ page }) => {
  await demo(page)
  await page.goto('/#/analiz/emeklilik')
  await page.getByRole('button', { name: 'Planı değiştir' }).click()
  const d = page.getByRole('dialog')
  await d.getByLabel('Emeklilikte aylık harcama').fill('beş bin')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(d.getByRole('alert')).toContainText('okunamadı')
  await d.getByLabel('Emeklilikte aylık harcama').fill('2.500')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByText(/ayda 2\.500 \$ için/)).toBeVisible()

  await page.goto('/#/analiz/simulasyon')
  await expect(page.getByText(/olasılıkla yeter/)).toBeVisible()
  await page.getByRole('button', { name: 'İyimser' }).click()
  await page.getByRole('button', { name: 'Örnek bir yol göster' }).click()
  await expect(page.getByText('Örnek yol', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Değiştir', exact: true }).click()
  await d.getByLabel('Aylık katkı').first().fill('2.345')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByRole('cell', { name: '2.345 $' })).toBeVisible()

  await page.goto('/#/analiz/ev')
  await page.getByRole('button', { name: /^Kendim seçeyim/ }).click()
  await page.getByRole('textbox', { name: 'Alım ayı' }).fill('2030-03')
  await expect(page.getByRole('heading', { name: 'Koşullar, Mart 2030' })).toBeVisible()

  await page.goto('/#/analiz/risk')
  await page.getByRole('button', { name: 'Varsayımlar' }).click()
  await d.getByLabel('Emtia ile ETF').fill('5')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(d.getByRole('alert')).toBeVisible()
  await d.getByLabel('Emtia ile ETF').fill('0,2')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(d).toBeHidden()

  await page.goto('/#/analiz/kredi')
  await page.getByRole('button', { name: 'Kredi ekle' }).click()
  await d.getByLabel('Adı').fill('Uydurma kredi')
  await d.getByLabel('Çekildiği ay').fill('2025-01')
  await d.getByLabel('Tutar').fill('120.000')
  await d.getByLabel('Aylık faiz').fill('0')
  await d.getByLabel('Vade').fill('12')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByRole('heading', { name: 'Uydurma kredi' })).toBeVisible()
  await page.getByRole('button', { name: 'TL', exact: true }).click()
  await expect(page.getByText('10.000 ₺').first()).toBeVisible()
})

test('nakit akışı ve geçmiş: dönem değişir, dayanıklılık denenir', async ({ page }) => {
  await demo(page)
  await page.goto('/#/analiz/nakit')
  await expect(page.getByRole('img', { name: /Gelen: Maaş .* Giden: Gider/ })).toBeVisible()
  await page.getByRole('button', { name: 'Gider', exact: true }).click()
  await expect(page.getByText('6 ay ortalaması')).toBeVisible()
  await page.getByLabel('Maaşsız geçen ay').fill('60')
  await page.getByLabel('Kaç yıl ileriye').fill('5')
  await expect(page.getByText('Yetmiyor').first()).toBeVisible()
  await page.getByLabel('Piyasadaki düşüş').fill('200')
  await expect(page.getByRole('alert')).toContainText('okunamadı')

  await page.goto('/#/analiz/gecmis')
  await expect(page.getByRole('heading', { level: 1, name: 'Geçmiş' })).toBeVisible()
  await page.getByLabel('Dönem', { exact: true }).selectOption('all')
  await expect(page.getByText('Eklenen para')).toBeVisible()
  await expect(page.getByText('Açıklanamayan fark')).toHaveCount(0)
  await page.getByRole('group', { name: 'Her ayın skoru ve yatırım getirisi' }).press('ArrowLeft')
  await expect(page.locator('.chart-tip')).toContainText('Skor')
})

test('altın ve kur: her ay altın denenir, krediler yan yana durur', async ({ page }) => {
  await demo(page)
  await page.goto('/#/analiz/altin')
  await page.getByLabel('İlk ay').fill('2020-01')
  await page.getByLabel('Son ay').fill('2020-12')
  await page.getByLabel('Her ay, $').fill('100')
  await expect(page.getByText('Yatırılan 1.200 $')).toBeVisible()
  await page.getByLabel('İlk ay').fill('2021-01')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('Başlangıç yılı').selectOption('2015-01')
  await expect(page.getByText(/Ocak 2015 ayındaki kur/)).toBeVisible()

  await page.goto('/#/analiz/kredi')
  await expect(page.getByRole('heading', { name: 'Krediler yan yana' })).toBeVisible()
  await expect(page.getByText('Altın olarak').first()).toBeVisible()
  await page.getByLabel(/Para yılda ne kadar/).fill('0')
  await expect(page.getByText('Taksitlerin değeri')).toBeVisible()

  await page.goto('/#/analiz')
  await page.getByRole('group', { name: 'Karşılaştırılanlar' }).getByRole('button', { name: 'S&P 500' }).click()
  await expect(page.locator('.legend').getByText('S&P 500')).toBeVisible()
})

test('tutarlar gizlenir, harcamada aranır, saat ve dağılım denenir', async ({ page }) => {
  await demo(page)
  await page.getByRole('button', { name: 'Tutarları gizle' }).filter({ visible: true }).click()
  await expect(page.locator('.hero')).toHaveText('••• $')
  for (const path of ['', 'varliklar', 'islemler', 'kapanis', 'analiz', 'analiz/nakit', 'analiz/gecmis', 'analiz/butce', 'analiz/skor', 'analiz/risk', 'analiz/emeklilik', 'analiz/simulasyon', 'analiz/ev', 'analiz/kredi', 'analiz/altin', 'analiz/harcama']) {
    await page.goto('/#/' + path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForTimeout(150)
    expect((await page.locator('.page').innerText()).split('\n').filter(l => /\d ([$₺]|USD|TRY)/.test(l)), path).toEqual([])
  }
  await page.reload()
  await page.getByRole('button', { name: 'Tutarları göster' }).filter({ visible: true }).click()

  await page.getByRole('searchbox', { name: 'Ara' }).fill('market')
  const some = page.getByRole('status').filter({ hasText: 'hareket' })
  await expect(some).toContainText(/^\d+ hareket/)
  await page.getByRole('searchbox', { name: 'Ara' }).fill('yokböylebirşey')
  await expect(page.getByText('Aradığın gibi hareket yok.')).toBeVisible()

  await page.goto('/#/analiz/butce')
  await page.getByRole('button', { name: 'TL', exact: true }).click()
  await page.getByLabel('Çalışacağın saat').fill('80')
  await page.getByLabel('Saat ücreti').fill('1.000')
  await page.getByLabel('Gider, ₺').fill('50.000')
  await expect(page.getByText('Gideri karşılamak için 50 saat yeter')).toBeVisible()
  await expect(page.getByText('+30.000 ₺')).toBeVisible()
  await page.getByRole('button', { name: 'Denemeyi sakla' }).click()
  await expect(page.getByText('Deneme saklandı')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Çalışacağın saat')).toHaveValue('80')

  await page.goto('/#/analiz/risk')
  await page.getByLabel('Kripto, %').fill('50')
  await expect(page.getByText(/hesapta 100’e oranlanır/)).toBeVisible()
})

test('para birimi her ekranda geçerlidir; Bugün planlara götürür', async ({ page }) => {
  await demo(page)
  await expect(page.locator('.hero')).toHaveText(/ \$$/)
  await page.getByRole('button', { name: 'TL', exact: true }).click()
  await expect(page.locator('.hero')).toHaveText(/ ₺$/)
  const paths = ['', 'varliklar', 'kapanis', 'analiz', 'analiz/nakit', 'analiz/gecmis', 'analiz/butce', 'analiz/skor', 'analiz/risk', 'analiz/emeklilik', 'analiz/simulasyon', 'analiz/ev', 'analiz/kredi', 'analiz/altin', 'analiz/harcama']
  for (const [button, other] of [['TL', /\d \$/], ['Dolar', /\d ₺/]] as const) {
    await page.goto('/#/')
    await page.getByRole('button', { name: button, exact: true }).click()
    for (const path of paths) {
      await page.goto('/#/' + path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForTimeout(200)
      const lines = (await page.locator('.page').innerText()).split('\n').filter(l => other.test(l))
      // Yalnız ana toplamın ve son kart ekstresinin altında öbür birimdeki karşılığı da yazar.
      expect(lines.length, path + ': ' + lines.join(' | ')).toBeLessThanOrEqual(path === '' || path === 'analiz/harcama' ? 1 : 0)
    }
  }
  await page.goto('/#/')
  await page.getByRole('link', { name: /^Kredi/ }).filter({ visible: true }).last().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Kredi' })).toBeVisible()
})

test('kapanışta fiyatlar ve kur hazır gelir, ürünlerden değer alınır', async ({ page }) => {
  await page.route('**/kur.json', r => r.fulfill({ json: { '2026-10-05': 40, '2026-10-30': 42 } }))
  await page.goto('/#/islemler')
  await page.getByRole('button', { name: 'Yeni işlem' }).click()
  const d = page.getByRole('dialog')
  await d.getByLabel('Tarih').fill('2026-10-06')
  await d.getByLabel('Kod').fill('UYD')
  await d.getByLabel('Fiyatının para birimi').selectOption('TRY')
  await d.getByLabel('Yeni hesabın adı').fill('Kasa')
  await d.getByLabel('Adet').fill('10')
  await d.getByLabel('Birim fiyat').fill('400')
  await expect(d.getByLabel('O günkü USD/TL kuru')).toHaveValue('40')
  await expect(d.getByText('5 Eki 2026')).toBeVisible()
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(d).toBeHidden()
  await page.goto('/#/kapanis/2026-10')
  await expect(page.getByLabel('Ay sonu USD/TL kuru')).toHaveValue('42')
  await page.getByLabel('Fiyat listesi yapıştır').fill('UYD\t840')
  await expect(page.getByLabel('UYD ay sonu fiyatı')).toHaveValue('840')
  await page.getByRole('button', { name: 'Kasa, ürünlerden gelen değeri yaz' }).click()
  await expect(page.getByLabel('Kasa ay sonu değeri')).toHaveValue('200')
})

test('bütçe: kayıt eklenir, plan yazılır, kapanışa taşınır', async ({ page }) => {
  await page.goto('/#/analiz/butce')
  await page.getByRole('button', { name: 'Hazır kalemlerle başla' }).click()
  await page.getByRole('button', { name: 'TL', exact: true }).filter({ visible: true }).click()
  const d = page.getByRole('dialog'), month = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' }).slice(0, 7)
  await page.getByRole('button', { name: /planı$/ }).click()
  await d.getByLabel('Maaş').fill('100.000')
  await d.getByLabel('Faturalar').fill('4.000')
  await d.getByLabel('Yatırım').fill('30.000')
  await expect(d.getByText('66.000')).toBeVisible()
  await d.getByRole('button', { name: 'Kaydet' }).click()
  for (const [item, value] of [['Maaş', '100.000'], ['Faturalar', '4.500']] as const) {
    await page.getByRole('button', { name: 'Kayıt ekle' }).click()
    await d.getByLabel('Kalem').selectOption({ label: item })
    await d.getByLabel('Tutar').fill(value)
    await d.getByRole('button', { name: 'Kaydet' }).click()
    await expect(d).toBeHidden()
  }
  await expect(page.getByText('500 ₺ aşıldı')).toBeVisible()
  await expect(page.getByText(/Gelirin %96 kadarı harcanmadı/)).toBeVisible()
  await page.getByRole('button', { name: /^Faturalar/ }).click()
  await d.getByRole('button', { name: 'Sil', exact: true }).click()
  await expect(page.getByText('4.000 ₺ kaldı')).toBeVisible()
  await page.goto('/#/islemler')
  await page.getByRole('button', { name: 'Yeni işlem' }).click()
  await d.getByLabel('Tarih').fill('2025-01-10'); await d.getByLabel('Kod').fill('UYD'); await d.getByLabel('Yeni hesabın adı').fill('Kasa')
  await d.getByLabel('Adet').fill('1'); await d.getByLabel('Birim fiyat').fill('1'); await d.getByLabel('O günkü USD/TL kuru').fill('40')
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await page.goto('/#/kapanis/' + month)
  await page.getByRole('button', { name: /^Bütçedeki .* tutarını yaz$/ }).first().click()
  await expect(page.getByLabel('Maaş')).not.toHaveValue('')
  await expect(page.getByText('Bütçeyle aynı.')).toBeVisible()
})

test('internetsiz açılır', async ({ page, context }) => {
  await demo(page)
  await expect(page.getByText('internetsiz de açılır')).toBeVisible({ timeout: 15000 })
  await context.setOffline(true)
  await page.goto('/#/analiz')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Analiz' })).toBeVisible()
})

test('Numbers aktarımı yüklenir; yeni dosya eskisinin yerine geçer', async ({ page }) => {
  const file = (day: string, quantity: number) => {
    const updatedAt = Date.parse(day + 'T00:00:00Z'), accountId = 'numbers:hesap:a', assetId = 'numbers:urun:x'
    return { name: 'aktarim.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      app: 'portfoy-aktarim', format: 1, date: day, plans: [], loans: [], notes: ['Uydurma düzeltme'],
      accounts: [{ id: accountId, name: 'Uydurma Kurum', assetClass: 'ETF', tlShare: 0, updatedAt }],
      assets: [{ id: assetId, ticker: 'UYD', name: 'Uydurma', assetClass: 'ETF', currency: 'USD', price: 12, priceFx: 1, priceDate: day, updatedAt }],
      transactions: [{ id: 'numbers:islem:' + quantity, date: '2026-01-05', type: 'buy', accountId, toAccountId: null, assetId, quantity, price: 10, fee: 0, currency: 'USD', fx: 1, usdTry: 40, note: '', seq: 1, updatedAt }],
      months: [{ month: '2026-01', usdTry: 40, prices: [], salary: null, expenses: null, statedReturn: null, note: '', updatedAt, rows: [{ accountId, open: 1000, contribution: 0, withdrawal: 0, transfer: 0, close: 1100 }] }],
    })) }
  }
  for (const [day, quantity] of [['2026-03-10', 5], ['2026-04-10', 8]] as const) {
    await page.goto('/#/ayarlar')
    await page.getByRole('button', { name: 'Dosya aç' }).click()
    const d = page.getByRole('dialog')
    await d.getByLabel('Aktarım dosyası').setInputFiles(file(day, quantity))
    await expect(d.getByText('1 ay kapanışı')).toBeVisible()
    await expect(d.getByText('Uydurma düzeltme')).toBeVisible()
    await expect(d.getByRole('row', { name: 'UYD 5 8' })).toHaveCount(quantity === 8 ? 1 : 0)
    await d.getByRole('button', { name: 'Yükle' }).click()
    await expect(d).toBeHidden()
  }
  await nav(page, 'İşlemler')
  await expect(page.getByText('1 kayıt', { exact: true })).toBeVisible()
  await expect(page.getByText('8 × 10')).toBeVisible()

  await nav(page, 'Varlıklar')
  await page.getByRole('button', { name: 'Fiyatları güncelle' }).click()
  const d = page.getByRole('dialog')
  await d.getByLabel('Fiyat listesi yapıştır').fill('Kod\tFiyat\nuyd\t120,5')
  await expect(d.getByLabel('UYD fiyatı')).toHaveValue('120,5')
  await expect(d.getByText('yeni fiyat öncekinden çok farklı')).toBeVisible()
  await d.getByLabel('Fiyat listesi yapıştır').fill('Kod\tFiyat\nuyd\t12,5')
  await expect(d.getByText('yeni fiyat öncekinden çok farklı')).toBeHidden()
  await d.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByRole('row', { name: /UYD/ }).getByText('100 $')).toBeVisible()
})
