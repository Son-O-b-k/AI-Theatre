// Run with `npm test`. Icons outside the app's own set: found by the names models write, kept in
// the lesson with their shape, and nothing but plain drawing shapes gets through.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ElementSchema, parseOp } from '../src/scene/schema'
import { lucideIcon } from './icons'

describe('icons beyond the app set', () => {
  test('the names models write find the right Lucide icon', () => {
    for (const name of ['memory-stick', 'RAM', 'hard disk', 'HardDrive', 'Servers', 'router-icon', 'lucide-wifi']) {
      assert.ok(lucideIcon(name), name)
    }
    assert.equal(lucideIcon('definitely-not-an-icon'), undefined)
  })

  test('an icon is kept with its shape; a card loses an icon it cannot draw, not itself', () => {
    const icon = parseOp({ op: 'el', id: 'ram', kind: 'icon', icon: 'memory-stick', label: 'RAM' })
    assert.ok(icon.op === 'el' && icon.element.kind === 'icon' && icon.element.glyph && icon.element.glyph.length > 0)
    const card = parseOp({ op: 'el', id: 'c', kind: 'box', icon: 'no-such-icon', label: 'Plain card' })
    assert.ok(card.op === 'el' && card.element.kind === 'box' && card.element.icon === undefined && card.element.label === 'Plain card')
    const known = parseOp({ op: 'el', id: 'k', kind: 'icon', icon: 'heart', label: 'Heart' })
    assert.ok(known.op === 'el' && known.element.kind === 'icon' && known.element.glyph === undefined, "the app's own icons are not copied in")
  })

  test('a lesson file cannot smuggle anything but plain shapes in as an icon', () => {
    const tampered = (glyph: unknown) => ElementSchema.safeParse({ id: 'x', kind: 'icon', icon: 'made-up', label: 'X', glyph }).success
    assert.equal(tampered([['path', { d: 'M0 0L10 10' }]]), true)
    assert.equal(tampered([['script', { d: 'alert(1)' }]]), false)
    assert.equal(tampered([['path', { onload: 'alert(1)' }]]), false)
    assert.equal(tampered([['path', { d: 'javascript:alert(1)' }]]), false)
    assert.equal(tampered([['image', { href: 'https://example.com/x.png' }]]), false)
  })
})
