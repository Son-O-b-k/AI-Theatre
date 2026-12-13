import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { LESSON_TOKENS } from '../../shared/plans'
import { entitlements } from './entitlements'
import { testLimits } from './testLimits'

afterEach(() => {
  delete process.env.TEST_LESSONS_PER_MONTH
  delete process.env.TEST_EXPORT_CHAPTERS
})

test('without the settings, plans keep their own limits', () => {
  assert.equal(testLimits(), null)
  assert.equal(entitlements('pro', 0).tokenAllowance > 3 * LESSON_TOKENS, true)
})

test('a test copy caps every plan, including lessons with your own AI key, but keeps what each plan unlocks', () => {
  process.env.TEST_LESSONS_PER_MONTH = '3'
  process.env.TEST_EXPORT_CHAPTERS = '1'
  assert.deepEqual(testLimits(), { lessons: 3, exportChapters: 1 })
  const pro = entitlements('pro', 0)
  assert.equal(pro.tokenAllowance, 3 * LESSON_TOKENS)
  assert.equal(pro.ownKeyAllowance, 3 * LESSON_TOKENS)
  assert.ok(pro.features.includes('videoExport'), 'paid features still unlock, so payments can be tested')
  assert.equal(entitlements('pro', 3 * LESSON_TOKENS).canGenerate, false)
  assert.equal(entitlements('free', 0).tokenAllowance, 3 * LESSON_TOKENS, 'the free plan too')
})

test('a setting that is not a whole number is ignored', () => {
  process.env.TEST_LESSONS_PER_MONTH = 'lots'
  assert.equal(testLimits(), null)
})
