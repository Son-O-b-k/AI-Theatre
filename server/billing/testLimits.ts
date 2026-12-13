// Limits for a test copy of the app, where plans are paid in test money (Pi Testnet) and so cost
// people nothing while the AI and the videos still cost us. Off unless set in .env:
//   TEST_LESSONS_PER_MONTH=3    every plan, paid or free, makes at most this many lessons a month
//   TEST_EXPORT_CHAPTERS=1      videos and LMS packages hold only the first chapters

import type { TestLimits } from '../../shared/protocol'

const count = (value: string | undefined) => {
  const n = Number(value)
  return value && Number.isInteger(n) && n >= 0 ? n : null
}

export function testLimits(): TestLimits | null {
  const lessons = count(process.env.TEST_LESSONS_PER_MONTH)
  const exportChapters = count(process.env.TEST_EXPORT_CHAPTERS)
  return lessons === null && exportChapters === null ? null : { lessons, exportChapters }
}
