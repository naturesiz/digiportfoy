import { z } from 'zod'
import { monthKey } from './types'

/** Plan ekranlarının varsayımları. Her plan tek kayıttır; oranlar 0,01 = %1. */
const num = z.number().finite()
const money = num.min(0).max(1e12)
const rate = num.gt(-1).max(10)
const months = z.number().int().min(1).max(600)

export const riskPlanSchema = z.object({
  id: z.literal('risk'),
  riskFree: rate,
  classes: z.array(z.object({ name: z.string().min(1).max(100), expected: rate, risk: num.min(0).max(10),
    /** Sınıfın portföyde olması istenen payı, 0–1. */
    target: num.min(0).max(1).optional() })).min(1).max(40),
  /** `classes` sırasıyla korelasyonlar. */
  correlation: z.array(z.array(num.min(-1).max(1)).max(40)).max(40),
  updatedAt: num,
}).refine(p => p.correlation.length === p.classes.length && p.correlation.every(r => r.length === p.classes.length), 'Korelasyon tablosu eksik')

export const retirementPlanSchema = z.object({
  id: z.literal('retirement'),
  birth: monthKey, retireAt: monthKey, endAge: z.number().int().min(40).max(120),
  /** Bugünkü dolarla aylık harcama hedefi. */
  monthlySpend: money.gt(0),
  /** Enflasyon ve maliyet düşülmüş yıllık getiri: temkinli, orta, iyimser. */
  returns: z.tuple([rate, rate, rate]),
  /** Aynı üç durumda emekliliğe kadarki getiri; `returns` sonrası içindir. Yoksa ev planındaki getiriden bulunur. */
  workReturns: z.tuple([rate, rate, rate]).optional(),
  /** Temkinli ve iyimser durumda katkının çarpanı; yoksa katkı üç durumda da aynıdır. */
  savingFactors: z.tuple([num.min(0).max(10), num.min(0).max(10)]).optional(),
  /** Ev alınmışsa emeklilikte aylık harcama, kira ve taksit hariç; yoksa harcamadan kira düşülür. */
  homeSpend: money.gt(0).nullable().optional(),
  /** Bugünkü dolarla emekli maaşı; yoksa 0. */
  pension: money, pensionAge: z.number().int().min(18).max(120),
  /** Planın sonunda kalması istenen tutar. */
  reserve: money,
  /** Aylık katkı; null ise son 24 ayın ortalaması kullanılır. */
  contribution: money.nullable(),
  updatedAt: num,
}).refine(p => p.retireAt > p.birth, 'Emeklilik ayı doğum ayından sonra olmalı')

export const housePlanSchema = z.object({
  id: z.literal('house'),
  /** Dolar cinsinden ev değeri, peşinat (masraflar dahil) ve kredi. */
  homeValue: money.gt(0), downPayment: money, loan: money,
  loanMonths: months, loanRate: num.min(0).max(1),
  /** Bugün ödenen aylık kira, TL. */
  rentTl: money, rentGrowth: rate,
  fxGrowth: rate, homeGrowth: rate,
  /** Emeklilik planı yoksa kullanılır; varsa ev de o planın getirisi ve katkısıyla hesaplanır. */
  portfolioReturn: rate, contribution: money,
  /** Peşinattan ve düşüşten sonra portföyde kalması gereken en az tutar. */
  buffer: money, shock: num.min(0).max(1),
  /** Taksitin kiradan en çok ne kadar fazla olabileceği, aylık dolar. */
  pressureLimit: money,
  /** İlk taksitin maaşa oranı için üst sınır. */
  burdenLimit: num.gt(0).max(5),
  updatedAt: num,
})

/** Yıllık getiri hedefi ve her ay eklenmek istenen tutar, dolar. */
export const goalPlanSchema = z.object({ id: z.literal('goal'), yearReturn: rate.min(0), monthlySaving: money,
  /** Genel hedeften farklı yılların getirisi, yıla göre. */
  yearRates: z.record(z.string().regex(/^\d{4}$/), rate.min(-0.9)).optional(), updatedAt: num })

/** Simülasyonun varsayımları ve bütün ileriye dönük hesapların kullandığı katkı evreleri. */
export const simulationPlanSchema = z.object({
  id: z.literal('simulation'),
  /** Yıllık oynaklık; null ise risk varsayımlarından ya da geçmiş kapanışlardan alınır. */
  volatility: num.min(0).max(3).nullable(),
  inflation: rate,
  paths: z.number().int().min(200).max(20_000), seed: z.number().int().min(1).max(2 ** 32 - 1),
  /** Aylık katkının değiştiği dönemler, ay sırasıyla. `growth` yıllık artıştır. */
  phases: z.array(z.object({ from: monthKey, name: z.string().max(100), monthly: money, growth: rate })).max(20)
    .refine(list => list.every((p, i) => !i || p.from > list[i - 1]!.from), 'Evreler ay sırasıyla ve farklı aylarda başlamalı'),
  updatedAt: num,
})

/** Bütçe ayarı: ayın bu gününden sonra gelen gelir gelecek ayındır; null ise geldiği ayın. */
export const budgetPlanSchema = z.object({ id: z.literal('budget'), lateDay: z.number().int().min(1).max(31).nullable(),
  /** Ay denemesi, TL: çalışılan saat, saat ücreti, ikramiye, harcırah ve gider; gider null ise ayın planından gelir. */
  trial: z.object({ hours: money, hourly: money, bonus: money, allowance: money, expense: money.nullable() }).optional(), updatedAt: num })

export const planSchema = z.union([riskPlanSchema, retirementPlanSchema, housePlanSchema, goalPlanSchema, simulationPlanSchema, budgetPlanSchema])

export const loanSchema = z.object({
  id: z.string().min(1).max(200), name: z.string().min(1).max(200),
  /** Kredinin çekildiği ay; ilk taksit bir sonraki aydadır. */
  month: monthKey,
  principal: money.gt(0), monthlyRate: num.min(0).max(1), months,
  /** Çekildiği gündeki USD/TL; null ise o ayın TCMB ortalaması. */
  usdTry: num.gt(0).nullable(),
  /** Vadesinden önce kapatıldığı ay; o ayın taksiti ve kalan borç birlikte ödenmiştir. */
  closed: monthKey.nullable().optional(),
  updatedAt: num,
}).refine(l => !l.closed || l.closed > l.month, 'Kapatıldığı ay, çekildiği aydan sonra olmalı')

export const EXPENSE_KINDS = ['spend', 'payment', 'planned'] as const
const short = z.string().max(300)
export const expenseRowSchema = z.object({
  date: z.string().max(10), text: short, amount: num,
  category: short.nullable(), card: short.nullable(), holder: short.nullable(), installment: short.nullable(),
  /** `payment` kart borcu ödemesidir, `planned` henüz gerçekleşmemiş taksittir; ikisi de gidere girmez. */
  kind: z.enum(EXPENSE_KINDS),
})
/** Bir ayın bütün kart hareketleri tek kayıttır; iade eksi tutardır, tutarlar TL'dir. */
export const expenseMonthSchema = z.object({ month: monthKey, rows: z.array(expenseRowSchema).min(1), updatedAt: num })

export type RiskPlan = z.infer<typeof riskPlanSchema>
export type RetirementPlan = z.infer<typeof retirementPlanSchema>
export type HousePlan = z.infer<typeof housePlanSchema>
export type SimulationPlan = z.infer<typeof simulationPlanSchema>
export type GoalPlan = z.infer<typeof goalPlanSchema>
export type Plan = z.infer<typeof planSchema>
export type Loan = z.infer<typeof loanSchema>
export type ExpenseRow = z.infer<typeof expenseRowSchema>
export type ExpenseMonth = z.infer<typeof expenseMonthSchema>
