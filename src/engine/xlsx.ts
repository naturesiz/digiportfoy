/** Excel (.xlsx) dosyasındaki sayfaların hücrelerini okur. Biçimler değil, yalnız değerler. */
export type Cell = string | number | null
export type Sheet = Cell[][]

const LIMIT = 80_000_000

async function inflate(bytes: Uint8Array<ArrayBuffer>) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > LIMIT) { await reader.cancel(); throw new Error('Excel dosyası çok büyük.') }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

/** Zip'in içindekiler dizininden dosya adı → açılmış metin. */
function unzip(buffer: ArrayBuffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer)
  let end = buffer.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('Bu bir Excel (.xlsx) dosyası değil.')
  const files = new Map<string, () => Promise<string>>()
  let at = view.getUint32(end + 16, true)
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Excel dosyası bozuk.')
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true), skip = view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      const body = bytes.slice(start, start + size)
      return new TextDecoder().decode(method === 0 ? body : await inflate(body))
    })
    at += 46 + nameLength + skip
  }
  return files
}

const parse = (text: string) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Excel dosyası bozuk.')
  return doc
}
const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)]
/** Sesletim yardımı (rPh) hücre metnine girmez. */
const words = (node: Element) => all(node, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent).join('')

function column(ref: string) {
  let n = 0
  for (const c of ref) { const k = c.charCodeAt(0); if (k < 65 || k > 90) break; n = n * 26 + k - 64 }
  return n - 1
}

export async function readXlsx(buffer: ArrayBuffer): Promise<Map<string, Sheet>> {
  const files = unzip(buffer)
  const read = async (path: string) => { const f = files.get(path); return f ? parse(await f()) : null }
  const book = await read('xl/workbook.xml'), links = await read('xl/_rels/workbook.xml.rels')
  if (!book || !links) throw new Error('Bu bir Excel (.xlsx) dosyası değil.')
  const targets = new Map(all(links, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')!.replace(/^\/?(xl\/)?/, 'xl/')]))
  const strings = await read('xl/sharedStrings.xml')
  const shared = strings ? all(strings, 'si').map(words) : []
  const sheets = new Map<string, Sheet>()
  for (const s of all(book, 'sheet')) {
    const id = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? s.getAttribute('r:id')
    const doc = await read(targets.get(id) ?? '')
    if (!doc) continue
    sheets.set(s.getAttribute('name') ?? '', all(doc, 'row').map(row => {
      const cells: Cell[] = []
      for (const c of all(row, 'c')) {
        const ref = c.getAttribute('r'), type = c.getAttribute('t'), raw = all(c, 'v')[0]?.textContent ?? null
        const value = type === 'inlineStr' ? words(c) : raw === null ? null : type === 's' ? shared[Number(raw)] ?? null
          : type === 'str' || type === 'd' ? raw : type === 'b' || type === 'e' ? null : Number(raw)
        cells[ref ? column(ref) : cells.length] = value
      }
      return Array.from(cells, v => v ?? null)
    }))
  }
  return sheets
}
