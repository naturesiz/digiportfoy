import { useState } from 'react'
import { plain, readPriceList } from '../engine/numbers'
import type { Asset } from '../engine/types'
import { Field } from './ui'

/** Numbers'tan yapıştırılan kod ve fiyat sütunlarını ürünlerle eşler. */
export function PriceList({ assets, onPrices }: { assets: Asset[]; onPrices: (prices: Map<string, string>) => void }) {
  const [found, setFound] = useState<number | null>(null)
  const paste = (text: string) => {
    const list = readPriceList(text)
    const prices = new Map(assets.flatMap(a => {
      const price = list.get(a.ticker.toLocaleUpperCase('en-US'))
      return price === undefined ? [] : [[a.id, plain(price, 8)] as const]
    }))
    setFound(text.trim() ? prices.size : null)
    if (prices.size) onPrices(prices)
  }
  return <Field label="Fiyat listesi yapıştır" hint={found === null ? 'Numbers’ta kod ve fiyat sütunlarını kopyala; her ürün kendi para biriminde olmalı' : `${found} ürünün fiyatı dolduruldu, kaydetmeden önce kontrol et`}>
    {id => <textarea id={id} className="input" rows={2} onChange={e => paste(e.target.value)} />}</Field>
}
