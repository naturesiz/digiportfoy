import type { Asset } from './types'

export const SECTORS = ['Teknoloji', 'İletişim', 'Finans', 'Sanayi', 'Ulaşım', 'Enerji', 'Temel tüketim', 'Tüketim', 'Malzeme', 'Sağlık', 'Gayrimenkul', 'Kamu hizmetleri', 'Fon', 'Emtia', 'Kripto', 'Diğer'] as const

/** İş kolu sorulmayan sınıflar. Hisselerin sektörü yazılmadıkça bilinmez. */
const BY_CLASS: Record<string, string> = { ETF: 'Fon', Fon: 'Fon', 'Para piyasası': 'Fon', Tahvil: 'Fon', Karma: 'Fon', Emtia: 'Emtia', Kripto: 'Kripto' }
export const sectorOf = (a: Pick<Asset, 'sector' | 'assetClass'>) => a.sector || BY_CLASS[a.assetClass] || null

/** Numbers ve borsa dökümlerindeki İngilizce adlar. */
const ENGLISH: Record<string, string> = {
  technology: 'Teknoloji', communication: 'İletişim', 'communication services': 'İletişim', bank: 'Finans', banks: 'Finans', financial: 'Finans', financials: 'Finans', industrials: 'Sanayi', industrial: 'Sanayi',
  aviation: 'Ulaşım', transportation: 'Ulaşım', energy: 'Enerji', 'consumer staples': 'Temel tüketim', 'consumer discretionary': 'Tüketim', materials: 'Malzeme', meterials: 'Malzeme', 'health care': 'Sağlık', healthcare: 'Sağlık',
  'real estate': 'Gayrimenkul', utilities: 'Kamu hizmetleri', fund: 'Fon', crypto: 'Kripto',
}
export const sectorName = (raw: string) => ENGLISH[raw.trim().toLowerCase()] ?? raw.trim()
