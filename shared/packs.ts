// Lesson credits sold in packs for Pi, on top of any plan: paid once, kept until used, and spent
// only once the plan's monthly credits are used up (server/billing/service.ts, recordUsage).
// A pack costs a little more per lesson than the plans, which stay the better deal for regular use.

import { PLANS, type Interval } from './plans'

export const PACK_IDS = ['credits-10', 'credits-30', 'credits-100'] as const
export type PackId = (typeof PACK_IDS)[number]

export interface CreditPack {
  id: PackId
  lessons: number
  /** Price in Pi, paid once. */
  piPrice: number
}

/** What a Pi payment buys, as its metadata says: a plan for a month or a year, or a pack of credits. */
export type PiPurchase = { plan: 'creator' | 'pro'; interval: Interval } | { pack: PackId }

export const CREDIT_PACKS: Record<PackId, CreditPack> = {
  'credits-10': { id: 'credits-10', lessons: 10, piPrice: 6 },
  'credits-30': { id: 'credits-30', lessons: 30, piPrice: 15 },
  'credits-100': { id: 'credits-100', lessons: 100, piPrice: 45 },
}

/** The price and the memo Pi shows the payer. */
export function priceOf(purchase: PiPurchase): { amount: number; memo: string } {
  if ('pack' in purchase) {
    const pack = CREDIT_PACKS[purchase.pack]
    return { amount: pack.piPrice, memo: `AI Theatre, ${pack.lessons} lesson credits` }
  }
  const plan = PLANS[purchase.plan]
  return { amount: plan.piPrice![purchase.interval], memo: `AI Theatre ${plan.name}, one ${purchase.interval}` }
}
