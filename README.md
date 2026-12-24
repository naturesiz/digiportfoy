# Portföy

Tarayıcıda çalışan, ana ekrana kurulabilen kişisel portföy defteri. Kayıtlar cihazdaki veritabanında durur; istenirse cihazlar arasında uçtan uca şifreli eşitlenir.

**Bu depoya gerçek finans verisi, dışa aktarılmış dosya ya da ekran görüntüsü konmaz.** Testler ve örnek veri uydurmadır.

- `src/engine`: hesaplar (maliyet, ay kapanışı, performans, skor, içe aktarma). Arayüzden bağımsızdır.
- `src/db`: yerel veritabanı, şifreli yedek, örnek veri.
- `src/sync`: cihazlar arası şifreli eşitleme. Birleştirme cihazda yapılır.
- `src/data/cpi.json`: ABD tüketici fiyat endeksi (herkese açık veri). `node scripts/update-cpi.mjs` yeniler; yayın iş akışı her ayın 18'inde kendisi çalıştırır.
- `sunucu`: yalnız şifreli kayıt tutan Cloudflare sunucusu.
- `src/features`: ekranlar.
- `onizleme`: örnek veriyle çalışan tek dosyalık önizleme (`npx vite build -c vite.onizleme.config.ts`).

```
npm ci
npm run dev     # geliştirme
npm run check   # tür denetimi, testler, derleme
npm run e2e     # dört ekran boyutunda tarayıcı testi
```

Tarayıcı testinden önce bir kez `cd sunucu && npm ci` gerekir; test, sunucuyu bilgisayarda çalıştırır.

## Eşitleme sunucusu

Cloudflare panelinden: Workers & Pages, Create application, GitHub, bu depo. Ad `portfoy-esitleme`, kök klasör `sunucu`,
derleme komutu `npm ci`, yayın komutu `npx wrangler deploy`. Komut satırından yayınlamak için:

`cd sunucu && npx wrangler login && npm run deploy` sunucuyu yayınlar. Verdiği adres, derlemeye `VITE_SYNC_URL` ile
(GitHub'da `deploy.yml`) yazılır. `sunucu/wrangler.jsonc` içindeki `ALLOWED_ORIGIN` uygulamanın adresi olmalıdır.

## Yayın

Depo sahibi bir kez Settings, Pages, Source: **GitHub Actions** seçer. Sonra `main` dalına her yükleme denenir ve yayınlanır.
