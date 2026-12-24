/** Numbers tablosunun bir ay için yazdığı toplamlar, dolar. Boş bırakılan alan karşılaştırılmaz. */
export interface NumbersTotals { close: number | null; saving: number | null; result: number | null }
export interface NumbersCheck {
  items: Array<{ key: keyof NumbersTotals; ours: number; theirs: number; difference: number; ok: boolean }>
  /** Bütün yazılanlar tutuyor mu; hiçbir şey yazılmadıysa null. */
  ok: boolean | null
  /** Farkın en olası yeri. */
  cause: 'opening' | 'flow' | 'close' | null
}

/** İki düzen birlikte kullanılırken ay sonu denetimi. Bir dolardan küçük fark yuvarlamadır. */
export function checkNumbers(ours: { close: number; contribution: number; withdrawal: number; result: number }, theirs: NumbersTotals): NumbersCheck {
  const mine: Record<keyof NumbersTotals, number> = { close: ours.close, saving: ours.contribution - ours.withdrawal, result: ours.result }
  const items = (['close', 'saving', 'result'] as const).flatMap(key => {
    const value = theirs[key], difference = value === null ? 0 : mine[key] - value
    return value === null ? [] : [{ key, ours: mine[key], theirs: value, difference, ok: Math.abs(difference) < 1 }]
  })
  const wrong = (key: keyof NumbersTotals) => items.some(i => i.key === key && !i.ok), right = (key: keyof NumbersTotals) => items.some(i => i.key === key && i.ok)
  return {
    items, ok: items.length ? items.every(i => i.ok) : null,
    // Ay sonu tutup getiri tutmuyorsa ya para girişi ya da açılış farklıdır.
    cause: wrong('close') ? 'close' : wrong('saving') ? 'flow' : wrong('result') && right('saving') ? 'opening' : null,
  }
}
