import { checkNumbers } from './numbersCheck'

const ours = { close: 1100.4, contribution: 50, withdrawal: 20, result: 70.4 }

it('bir doların altındaki fark tutar sayılır, boş alan karşılaştırılmaz', () => {
  expect(checkNumbers(ours, { close: 1100, saving: 30, result: null })).toMatchObject({ ok: true, cause: null, items: [{ key: 'close' }, { key: 'saving' }] })
  expect(checkNumbers(ours, { close: null, saving: null, result: null }).ok).toBeNull()
})
it('farkın nereden geldiğini söyler', () => {
  expect(checkNumbers(ours, { close: 1200, saving: 30, result: 170 })).toMatchObject({ ok: false, cause: 'close' })
  expect(checkNumbers(ours, { close: 1100, saving: 80, result: 20 })).toMatchObject({ ok: false, cause: 'flow' })
  const opening = checkNumbers(ours, { close: 1100, saving: 30, result: 95.4 })
  expect(opening.cause).toBe('opening')
  expect(opening.items[2]!.difference).toBeCloseTo(-25)
})
