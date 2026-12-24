/** Yıllık oranın aylık karşılığı. */
export const monthlyRate = (annual: number) => Math.expm1(Math.log1p(annual) / 12)

/** Eşit taksitli kredinin aylık ödemesi. */
export function payment(principal: number, rate: number, months: number) {
  if (principal <= 0 || months <= 0) return 0
  if (rate === 0) return principal / months
  const growth = (1 + rate) ** months
  return principal * rate * growth / (growth - 1)
}
/** `paid` taksit ödendikten sonra kalan anapara. */
export function balanceAfter(principal: number, rate: number, months: number, paid: number) {
  if (paid >= months) return 0
  const amount = payment(principal, rate, months)
  if (rate === 0) return Math.max(0, principal - amount * paid)
  const growth = (1 + rate) ** paid
  return Math.max(0, principal * growth - amount * (growth - 1) / rate)
}

export const monthsBetween = (from: string, to: string) => {
  const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  return n(to) - n(from)
}
