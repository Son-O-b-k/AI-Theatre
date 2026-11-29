// Shared geometry: the stage draws with it, the compiler moves tokens along links with it,
// and the layout check measures with it, so all three agree on where things are.

import type { Element, ElementOf } from './schema'
import { lineHeight, textWidth, wrapText } from './text'
import { photoSize } from './images'
import { artSize, chainExtent, CHART, CHIP, chipWidth, counterExtent, GROUP, groupTitleWidth, tableLayout, tabsLayout, timelineExtent } from './widgets'

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** An element at a specific position and scale (its values at some moment). */
export interface Placed {
  el: Element
  x: number
  y: number
  scale: number
  /** A group's frame, which arrows to the group end at (see groupFrame). */
  frame?: Rect
}

export const LABEL_SIZE = 22
/** The ring of a pin on a photo. */
export const PIN_RADIUS = 15
export const LINK_LABEL_SIZE = 18
const LABEL_GAP = 12

/** Half width and height of the shape around its centre, unscaled. Null for links and groups, which are drawn around other things. */
export function shapeExtent(el: Element): { hw: number; hh: number } | null {
  switch (el.kind) {
    case 'box':
      return { hw: el.w / 2, hh: el.h / 2 }
    case 'circle':
    case 'dot':
      return { hw: el.r, hh: el.r }
    case 'icon':
      return { hw: el.size / 2, hh: el.size / 2 }
    case 'text': {
      const lines = wrapText(el.text, el.size, el.width)
      const widest = Math.max(...lines.map((line) => textWidth(line, el.size)))
      return { hw: widest / 2, hh: (lines.length * lineHeight(el.size)) / 2 }
    }
    case 'illustration': {
      const { w, h } = artSize(el)
      return { hw: w / 2, hh: h / 2 }
    }
    case 'chart':
      return { hw: CHART.width / 2, hh: CHART.height / 2 }
    case 'counter':
      return counterExtent(el)
    case 'timeline':
      return timelineExtent(el)
    case 'table': {
      const { width, height } = tableLayout(el)
      return { hw: width / 2, hh: height / 2 }
    }
    case 'photo': {
      const { w, h } = photoSize(el)
      return { hw: w / 2, hh: h / 2 }
    }
    case 'pin':
      return { hw: PIN_RADIUS, hh: PIN_RADIUS }
    case 'tabs': {
      const { width, height } = tabsLayout(el)
      return { hw: width / 2, hh: height / 2 }
    }
    case 'chain':
      return chainExtent(el)
    case 'link':
    case 'group':
      return null
  }
}

type Labelled = Exclude<Element, ElementOf<'text' | 'link' | 'group' | 'tabs'>>

/** Shapes whose label is drawn with them; text needs none, links and groups draw their own. */
export const hasShapeLabel = (el: Element): el is Labelled =>
  Boolean(el.label) && el.kind !== 'text' && el.kind !== 'link' && el.kind !== 'group' && el.kind !== 'tabs'

export function labelPosition(el: Labelled): 'below' | 'above' | 'inside' {
  if (el.labelAt) return el.labelAt
  return (el.kind === 'box' || el.kind === 'circle') && !el.icon ? 'inside' : 'below'
}

/** Where a shape's label sits, relative to the element centre. */
export function labelOffset(el: Labelled): number {
  const { hh } = shapeExtent(el)!
  switch (labelPosition(el)) {
    case 'inside':
      return (el.kind === 'box' || el.kind === 'circle') && el.icon ? hh * 0.5 : 0
    case 'above':
      return -(hh + LABEL_GAP + LABEL_SIZE / 2)
    case 'below':
      return hh + LABEL_GAP + LABEL_SIZE / 2
  }
}

/** Icon size and vertical offset inside a box or circle. */
export function innerIcon(el: ElementOf<'box' | 'circle'>): { size: number; y: number } {
  const labelInside = hasShapeLabel(el) && labelPosition(el) === 'inside'
  if (el.kind === 'box') {
    const size = Math.min(el.w, el.h) * (labelInside ? 0.36 : 0.46)
    return { size, y: labelInside ? -el.h * 0.12 : 0 }
  }
  const size = el.r * (labelInside ? 0.75 : 0.95)
  return { size, y: labelInside ? -el.r * 0.2 : 0 }
}

/** Bounding box of the shape and its outside label, or null for strokes and links. */
export function bounds({ el, x, y, scale, frame }: Placed): Rect | null {
  if (frame) return frame
  const extent = shapeExtent(el)
  if (!extent) return null
  let rect: Rect = { x0: -extent.hw, y0: -extent.hh, x1: extent.hw, y1: extent.hh }

  if (hasShapeLabel(el) && labelPosition(el) !== 'inside') {
    const offset = labelOffset(el)
    const half = textWidth(el.label!, LABEL_SIZE) / 2
    rect = {
      x0: Math.min(rect.x0, -half),
      x1: Math.max(rect.x1, half),
      y0: Math.min(rect.y0, offset - LABEL_SIZE / 2),
      y1: Math.max(rect.y1, offset + LABEL_SIZE / 2),
    }
  }
  const tag = chipOf(el)
  if (tag) {
    const half = chipWidth(tag.text) / 2
    rect = { x0: Math.min(rect.x0, -half), x1: Math.max(rect.x1, half), y0: rect.y0, y1: Math.max(rect.y1, tag.y + CHIP.height / 2) }
  }
  return { x0: x + rect.x0 * scale, y0: y + rect.y0 * scale, x1: x + rect.x1 * scale, y1: y + rect.y1 * scale }
}

/** A shape's chip and the height of its centre: under the label when the label is below, else under the shape. */
export function chipOf(el: Element): { text: string; y: number } | null {
  if (!('chip' in el) || !el.chip) return null
  const { hh } = shapeExtent(el)!
  const below = hasShapeLabel(el) && labelPosition(el) === 'below' ? labelOffset(el) + LABEL_SIZE / 2 : hh
  return { text: el.chip, y: below + CHIP.gap + CHIP.height / 2 }
}

/** The frame drawn around a group's members: around them all, with room for the title at the top. */
export function groupFrame(members: Placed[], group?: Element): Rect | null {
  const rects = members.map(bounds).filter((rect): rect is Rect => Boolean(rect))
  if (rects.length === 0) return null
  const scale = members[0].scale
  const pad = GROUP.pad * scale
  const frame = {
    x0: Math.min(...rects.map((r) => r.x0)) - pad,
    y0: Math.min(...rects.map((r) => r.y0)) - pad - GROUP.label * scale,
    x1: Math.max(...rects.map((r) => r.x1)) + pad,
    y1: Math.max(...rects.map((r) => r.y1)) + pad,
  }
  // Never narrower than its title.
  const short = (group?.kind === 'group' ? groupTitleWidth(group) * scale : 0) - (frame.x1 - frame.x0)
  return short > 0 ? { ...frame, x0: frame.x0 - short / 2, x1: frame.x1 + short / 2 } : frame
}

/** A group placed as an arrow end: its frame, around wherever its members are. */
export function placedGroup(group: Element, members: Placed[]): Placed | null {
  const frame = groupFrame(members, group)
  return frame ? { el: group, x: (frame.x0 + frame.x1) / 2, y: (frame.y0 + frame.y1) / 2, scale: 1, frame } : null
}

/**
 * The point where a ray from the element's centre towards `toward` leaves it.
 * Boxes, text and anything with an outside label are treated as their full bounding box,
 * so links never run through a label.
 */
function edgePoint(placed: Placed, toward: Point, gap: number): Point {
  const { el, x, y } = placed
  const dx = toward.x - x
  const dy = toward.y - y
  const length = Math.hypot(dx, dy)
  if (length === 0) return { x, y }
  const ux = dx / length
  const uy = dy / length

  const rect = bounds(placed)
  let distance = 0
  const round = el.kind === 'circle' || el.kind === 'dot' || el.kind === 'icon'
  if (rect && (!round || (hasShapeLabel(el) && labelPosition(el) !== 'inside'))) {
    const tx = ux > 0 ? (rect.x1 - x) / ux : ux < 0 ? (rect.x0 - x) / ux : Infinity
    const ty = uy > 0 ? (rect.y1 - y) / uy : uy < 0 ? (rect.y0 - y) / uy : Infinity
    distance = Math.min(tx, ty)
  } else if (rect) {
    distance = (rect.x1 - rect.x0) / 2
  }
  return { x: x + ux * (distance + gap), y: y + uy * (distance + gap) }
}

export interface LinkGeometry {
  d: string
  at(u: number): Point
}

/** A quadratic curve between two elements, clipped to their outlines. `curve` bends it sideways (-1..1). */
export function linkGeometry(from: Placed, to: Placed, curve: number): LinkGeometry {
  // A frame is big: bend the arrow between the points where it would leave the two ends, not between
  // their centres, whose middle may be inside the frame.
  const a = to.frame ? edgePoint(from, to, 0) : from
  const b = from.frame || to.frame ? edgePoint(to, from, 0) : to
  const anchorA = from.frame ? edgePoint(from, b, 0) : a
  const dx = b.x - anchorA.x
  const dy = b.y - anchorA.y
  const length = Math.hypot(dx, dy) || 1
  const control = {
    x: (anchorA.x + b.x) / 2 + (-dy / length) * curve * length * 0.5,
    y: (anchorA.y + b.y) / 2 + (dx / length) * curve * length * 0.5,
  }
  const start = edgePoint(from, control, 8)
  const end = edgePoint(to, control, 8)

  const at = (u: number): Point => {
    const v = 1 - u
    return {
      x: v * v * start.x + 2 * v * u * control.x + u * u * end.x,
      y: v * v * start.y + 2 * v * u * control.y + u * u * end.y,
    }
  }
  const r = (n: number) => Math.round(n * 10) / 10
  return { d: `M ${r(start.x)} ${r(start.y)} Q ${r(control.x)} ${r(control.y)} ${r(end.x)} ${r(end.y)}`, at }
}
