import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportConcurrency, Slots } from './index'

test('exports beyond the limit wait in order, hear how many are ahead, and start as slots free up', async () => {
  const slots = new Slots(2)
  const heard: Record<string, (number | undefined)[]> = { c: [], d: [] }
  const started: string[] = []
  const run = (name: string) =>
    slots.acquire((n) => heard[name]?.push(n)).then((release) => {
      started.push(name)
      return release
    })

  const a = await run('a')
  const b = await run('b')
  const c = run('c')
  const d = run('d')
  await Promise.resolve()
  assert.deepEqual(started, ['a', 'b'])
  assert.deepEqual([heard.c, heard.d], [[0], [1]], 'c is next; one is ahead of d')

  a()
  a() // releasing twice frees only one slot
  const releaseC = await c
  assert.deepEqual(started, ['a', 'b', 'c'])
  assert.deepEqual(heard.d, [1, 0], 'd moved up')
  b()
  const releaseD = await d
  assert.deepEqual(started, ['a', 'b', 'c', 'd'])
  assert.deepEqual([heard.c.at(-1), heard.d.at(-1)], [undefined, undefined], 'no longer waiting once started')

  releaseC()
  releaseD()
  const e = await run('e')
  const f = await run('f')
  assert.deepEqual(started.slice(-2), ['e', 'f'], 'both slots are free again')
  e()
  f()
})

test('the limit comes from EXPORT_CONCURRENCY, at least 1, and 2 by default', () => {
  assert.equal(exportConcurrency({}), 2)
  assert.equal(exportConcurrency({ EXPORT_CONCURRENCY: '4' }), 4)
  assert.equal(exportConcurrency({ EXPORT_CONCURRENCY: '0' }), 2)
  assert.equal(exportConcurrency({ EXPORT_CONCURRENCY: 'many' }), 2)
})
