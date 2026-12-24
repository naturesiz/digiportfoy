/** Tırnaklı alanları, çift tırnağı, CRLF'yi ve noktalı virgüllü dosyaları okur. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const delimiter = detect(text)
  const records: string[][] = []
  let record: string[] = [], field = '', quoted = false
  const endRecord = () => {
    record.push(field.trim())
    if (record.some(Boolean)) records.push(record)
    record = []; field = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') { field += '"'; i++ }
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === delimiter) { record.push(field.trim()); field = '' }
    else if (c === '\n') endRecord()
    else if (c !== '\r') field += c
  }
  if (quoted) throw new Error('Dosyada kapanmamış bir tırnak var.')
  if (field || record.length) endRecord()
  return records
}

function detect(text: string) {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let quoted = false
  for (const c of text.slice(0, 20000)) {
    if (c === '"') quoted = !quoted
    else if (!quoted && c in counts) counts[c]!++
  }
  // Ondalık virgüllü dosyada virgül çok geçer; ayırıcı o zaman noktalı virgüldür.
  if (counts['\t']! > counts[';']! && counts['\t']! > counts[',']! ) return '\t'
  return counts[';']! >= 3 && counts[';']! * 2 > counts[',']! ? ';' : ','
}
