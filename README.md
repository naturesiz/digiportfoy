# Portföy

Tarayıcıda çalışan, ana ekrana kurulabilen kişisel portföy defteri. Kayıtlar cihazdaki veritabanında durur.

**Bu depoya gerçek finans verisi, dışa aktarılmış dosya ya da ekran görüntüsü konmaz.** Testler ve örnek veri uydurmadır.

- `src/engine`: hesaplar (maliyet, ay kapanışı, skor, içe aktarma). Arayüzden bağımsızdır.
- `src/db`: yerel veritabanı, şifreli yedek, örnek veri.
- `src/features`: ekranlar.
- `onizleme`: örnek veriyle çalışan tek dosyalık önizleme (`npx vite build -c vite.onizleme.config.ts`).

```
npm ci
npm run dev     # geliştirme
npm run check   # tür denetimi, testler, derleme
npm run e2e     # dört ekran boyutunda tarayıcı testi
```
