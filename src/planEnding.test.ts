import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BillingSummary } from '../shared/protocol'
import { planEnding } from './planEnding'

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-12-12T12:00:00Z')
const billing = (end: number | null, status = 'prepaid', plan: 'creator' | 'free' = 'creator') =>
  ({
    plan,
    subscription: { plan, interval: 'month', status, currentPeriodEnd: end === null ? null : new Date(now.getTime() + end).toISOString(), cancelAtPeriodEnd: true },
  }) as unknown as BillingSummary

test('a Pi plan is reminded of in its last five days, again on the last day, and for a week after it ends', () => {
  assert.equal(planEnding(billing(6 * DAY), now), null, 'not yet')
  const soon = planEnding(billing(4 * DAY), now)!
  assert.match(soon.message, /Creator plan ends in 4 days/)
  const last = planEnding(billing(DAY / 2), now)!
  assert.match(last.message, /ends tomorrow/)
  assert.notEqual(last.key, soon.key, 'dismissing the first does not hide the last-day one')
  assert.match(planEnding(billing(-DAY), now)!.message, /ended on .*free plan/)
  assert.equal(planEnding(billing(-8 * DAY), now), null, 'long ago')
})

test('only plans paid in Pi: subscriptions that renew, and the free plan, get no reminder', () => {
  assert.equal(planEnding(billing(2 * DAY, 'active'), now), null)
  assert.equal(planEnding(billing(2 * DAY, 'prepaid', 'free'), now), null)
  assert.equal(planEnding(billing(null), now), null)
  assert.equal(planEnding({ subscription: null } as unknown as BillingSummary, now), null)
})
