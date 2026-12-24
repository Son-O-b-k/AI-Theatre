// The scene language the AI writes, streamed as JSON Lines ("ops").
// It is a storyboard: boards (screens) of labelled shapes and links, and beats (a spoken
// sentence plus what happens on screen while it is said). The AI never positions or times
// anything: src/scene/layout.ts places each board and src/scene/compile.ts derives the timing.

import { z, ZodError } from 'zod'
import { ICONS, ILLUSTRATIONS } from './library'
import { toColor } from './palette'

export const SCENE_VERSION = 3

/** Pictures are only ever served by this app (server/images.ts), never fetched from elsewhere. */
export const IMAGE_URL = /^\/api\/images\/[0-9a-f]{16}\.(png|jpg|webp|gif)$/

/** The shape of a lesson's video: landscape (16:9), vertical (9:16, for Shorts, Reels, TikTok) or square. */
export const FORMATS = ['landscape', 'portrait', 'square'] as const
export type Format = (typeof FORMATS)[number]
export const DEFAULT_FORMAT: Format = 'landscape'

export interface StageFrame {
  width: number
  height: number
  /** Where diagrams go: below the board title, above the strip where captions are shown. */
  safe: { x0: number; x1: number; y0: number; y1: number }
  /** The centre of a board's title, and how wide it may be before it wraps. */
  titleY: number
  titleWidth: number
}

/** Shapes and text keep their size in every format; the stage around them changes. */
export const STAGES: Record<Format, StageFrame> = {
  landscape: { width: 1280, height: 720, safe: { x0: 60, x1: 1220, y0: 104, y1: 590 }, titleY: 54, titleWidth: 1100 },
  // Room for a two-line title at the top and captions at the bottom, clear of app overlays.
  portrait: { width: 720, height: 1280, safe: { x0: 44, x1: 676, y0: 210, y1: 1080 }, titleY: 120, titleWidth: 620 },
  square: { width: 1080, height: 1080, safe: { x0: 56, x1: 1024, y0: 140, y1: 930 }, titleY: 64, titleWidth: 940 },
}

export const stageOf = (format: Format | undefined): StageFrame => STAGES[format ?? DEFAULT_FORMAT] ?? STAGES[DEFAULT_FORMAT]

export const FORMAT_LABELS: Record<Format, string> = { landscape: 'Landscape 16:9', portrait: 'Vertical 9:16', square: 'Square 1:1' }

/**
 * Who a lesson is for. It sets how the AI explains (every term in everyday words for someone new),
 * how fast the voice speaks, and how long each step rests before the next.
 */
export const LEVELS = ['beginner', 'some', 'expert'] as const
export type Level = (typeof LEVELS)[number]
export const LEVEL_LABELS: Record<Level, string> = { beginner: 'New to this', some: 'Some experience', expert: 'Expert' }
/** New lessons are for someone new to the topic. Lessons made before levels existed keep "some". */
export const DEFAULT_LEVEL: Level = 'beginner'
/** The voice's speed (1 is the voice's own) and the rest after each step, in seconds. */
export const LEVEL_PACE: Record<Level, { speech: number; rest: number }> = {
  beginner: { speech: 0.8, rest: 0.9 },
  some: { speech: 1, rest: 0 },
  expert: { speech: 1.08, rest: 0 },
}
export const paceOf = (level: Level | undefined) => LEVEL_PACE[level ?? 'some'] ?? LEVEL_PACE.some

/** How a lesson is drawn: chalk on a slate board, or hand-lettered marker on a black one. */
export const LOOKS = ['chalk', 'marker'] as const
export type Look = (typeof LOOKS)[number]
export const LOOK_LABELS: Record<Look, string> = { chalk: 'Chalkboard', marker: 'Marker on black' }

export const LAYOUTS = ['row', 'column', 'grid', 'flow', 'cycle', 'tree'] as const
export type Layout = (typeof LAYOUTS)[number]

/** Colours are forgiving: near names map to the palette, anything else falls back to the default. */
const color = z.unknown().transform(toColor)
const id = z.string().regex(/^[A-Za-z][\w-]{0,47}$/, 'ids start with a letter and use letters, digits, - or _')
/** Unknown icon names are dropped rather than failing the whole element. */
const icon = z.string().optional()

/**
 * An icon outside the app's own set, as the server found it in the full Lucide set when the AI named
 * it. Only plain drawing shapes and their geometry are kept: a lesson file may come from anywhere.
 */
const GLYPH_TAGS = ['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'] as const
const GLYPH_ATTRIBUTES = ['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'points'] as const
const glyph = z
  .array(
    z.tuple([
      z.enum(GLYPH_TAGS),
      z.partialRecord(z.enum(GLYPH_ATTRIBUTES), z.union([z.number(), z.string().regex(/^[\d\s.,eE+\-MmLlHhVvCcSsQqTtAaZz]{0,2000}$/)])),
    ]),
  )
  .min(1)
  .max(40)
  .optional()
  .catch(undefined)
export type Glyph = NonNullable<z.infer<typeof glyph>>

/** Looks up an icon outside the app's own set (the server sets this, with the full Lucide set). */
let findIcon: ((name: string) => Glyph | undefined) | undefined
export function lookUpIconsWith(find: (name: string) => Glyph | undefined): void {
  findIcon = find
}
/** An icon of the app's own set keeps its name; another the server can find is kept with its shape. */
function iconFields(name: unknown): { icon?: string; glyph?: Glyph } {
  if (typeof name !== 'string' || !name.trim()) return {}
  const own = name.trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (own in ICONS) return { icon: own }
  const found = findIcon?.(name)
  return found ? { icon: own, glyph: found } : {}
}
/** A card's icon must be drawable: one of the app's, or one that comes with its shape. */
const drawable = (el: { icon?: string; glyph?: Glyph }) => !el.icon || el.icon in ICONS || Boolean(el.glyph)

/** A small badge on a shape's corner: done/working, failed/blocked, a question, a warning. */
export const MARKS = ['ok', 'no', 'ask', 'warn'] as const
const MARK_ALIASES: Record<string, (typeof MARKS)[number]> = {
  check: 'ok', tick: 'ok', yes: 'ok', up: 'ok', done: 'ok', success: 'ok',
  x: 'no', cross: 'no', fail: 'no', error: 'no', down: 'no', blocked: 'no',
  question: 'ask', unknown: 'ask', '?': 'ask',
  warning: 'warn', alert: 'warn', '!': 'warn',
}
const mark = z
  .unknown()
  .transform((value) => {
    const name = String(value ?? '').trim().toLowerCase()
    return (MARKS as readonly string[]).includes(name) ? (name as (typeof MARKS)[number]) : MARK_ALIASES[name]
  })
  .optional()

/** A small tag under a shape: a count or detail ("Acme · 50"). */
const chip = z.preprocess((value) => (value == null || String(value).trim() === '' ? undefined : String(value).trim().slice(0, 32)), z.string().optional())
/** How full a drawing is, 0..1 (percentages are understood). */
const level = z.coerce
  .number()
  .transform((n) => (n > 1 ? n / 100 : n))
  .pipe(z.number().min(0).max(1))
  .optional()
  .catch(undefined)

const ids = z.union([z.string(), z.array(z.string()).min(1)]).transform((value) => (Array.isArray(value) ? value : [value]))

/**
 * Where a shape goes relative to another on its board ("below" the directory). Shapes on the same
 * side of the same shape line up beside each other, centred on it. The layout works out the rest.
 */
export const SIDES = ['below', 'above', 'left', 'right'] as const
export type Side = (typeof SIDES)[number]
const place = z.object({ side: z.enum(SIDES), of: z.string() }).optional().catch(undefined)

/** How models write it: {"below":"db"}, {"left_of":"db"}, {"rightOf":"db"}, {"under":"db"}. */
const SIDE_WORDS: Record<string, Side> = {
  below: 'below', under: 'below', beneath: 'below', underneath: 'below',
  above: 'above', over: 'above', on_top_of: 'above',
  left_of: 'left', leftof: 'left', left: 'left', to_the_left_of: 'left',
  right_of: 'right', rightof: 'right', right: 'right', to_the_right_of: 'right', beside: 'right', next_to: 'right',
}

/** The written form of a place, for showing the AI its own scene again. */
export const SIDE_FIELDS: Record<Side, string> = { below: 'below', above: 'above', left: 'left_of', right: 'right_of' }

const common = {
  id,
  color: color.optional(),
  label: z.string().optional(),
  labelAt: z.enum(['below', 'above', 'inside']).optional(),
  place,
}

/** A bar of a chart: {"label","value"} or ["label", value]. */
const bar = z.union([
  z.object({ label: z.coerce.string(), value: z.coerce.number() }),
  z.tuple([z.coerce.string(), z.coerce.number()]).transform(([label, value]) => ({ label, value })),
])
const moment = z.object({ at: z.coerce.string(), label: z.coerce.string().default('') })

export const ElementSchema = z.discriminatedUnion('kind', [
  z
    .object({ ...common, kind: z.literal('box'), w: z.number().min(60).max(400).default(170), h: z.number().min(40).max(300).default(110), icon, glyph, mark, chip })
    .refine(drawable, { message: 'unknown icon', path: ['icon'] }),
  z.object({ ...common, kind: z.literal('circle'), r: z.number().min(20).max(150).default(55), icon, glyph, mark, chip }).refine(drawable, { message: 'unknown icon', path: ['icon'] }),
  z
    .object({ ...common, kind: z.literal('icon'), icon: z.string(), glyph, size: z.number().min(24).max(200).default(72), mark, chip })
    .refine(drawable, { message: 'unknown icon', path: ['icon'] }),
  z.object({ ...common, kind: z.literal('dot'), r: z.number().min(4).max(30).default(10) }),
  z.object({
    ...common,
    kind: z.literal('text'),
    text: z.string().min(1),
    size: z.number().min(16).max(64).default(28),
    weight: z.number().default(500),
    width: z.number().min(200).max(1100).default(900),
    /** Notes are handwritten; board titles are set in the sans-serif. */
    font: z.enum(['hand', 'sans']).optional(),
  }),
  /** A drawing from content/illustrations; `size` is its longer side. `accent` colours its details. */
  z.object({
    ...common,
    kind: z.literal('illustration'),
    art: z.string().refine((n) => n in ILLUSTRATIONS, 'unknown illustration'),
    size: z.number().min(80).max(420).default(190),
    accent: color.optional(),
    mark,
    chip,
    /** How full it is (a database filling up, a battery draining); "fill" actions change it. */
    level,
  }),
  /** A bar chart whose bars grow in, with real numbers. */
  z.object({ ...common, kind: z.literal('chart'), bars: z.array(bar).min(1).max(12), unit: z.string().max(12).optional() }),
  /** A number that counts from `from` to `to` as it appears. */
  z.object({
    ...common,
    kind: z.literal('counter'),
    from: z.coerce.number().default(0),
    to: z.coerce.number(),
    prefix: z.string().max(4).default(''),
    suffix: z.string().max(12).default(''),
    decimals: z.number().int().min(0).max(3).default(0),
    size: z.number().min(40).max(120).default(64),
  }),
  /** Dated moments along a line, revealed left to right. */
  z.object({ ...common, kind: z.literal('timeline'), points: z.array(moment).min(2).max(8) }),
  /** A small table, revealed row by row. */
  z.object({
    ...common,
    kind: z.literal('table'),
    columns: z.array(z.coerce.string()).min(1).max(5),
    rows: z.array(z.array(z.coerce.string())).min(1).max(7),
  }),
  /**
   * A labelled frame around other shapes on the board: a dashed zone ("Your home network",
   * "Before" / "After"), or a window with a title bar (a computer, an app, a server).
   */
  z.object({
    ...common,
    kind: z.literal('group'),
    contains: ids.pipe(z.array(z.string()).max(8)),
    style: z.enum(['zone', 'window']).optional().catch(undefined),
  }),
  /**
   * One of the creator's pictures (src/scene/images.ts). The AI names it by `image` ("img1"); the
   * rest is filled in from the picture itself, so the stage, viewer and exports need nothing else.
   */
  z.object({
    ...common,
    kind: z.literal('photo'),
    image: z.coerce.string(),
    /** Its longer side. */
    size: z.number().min(160).max(900).default(460),
    src: z.string().regex(IMAGE_URL).optional(),
    /** Width over height. */
    aspect: z.number().min(0.1).max(10).optional(),
    look: z.enum(['photo', 'sketch']).optional(),
    /** Named places in the picture, 0..1 from its top left. */
    spots: z.record(z.string(), z.tuple([z.number(), z.number()])).optional(),
    credit: z.string().max(200).optional(),
  }),
  /**
   * The options being compared, as tabs across the top of the board ("Hash", "Range", "Directory");
   * one is lit, and "tab" actions move to another.
   */
  z.object({
    ...common,
    kind: z.literal('tabs'),
    items: z.array(z.coerce.string().trim().min(1).max(28)).min(2).max(6),
    current: z.union([z.number(), z.string()]).optional(),
  }),
  /** A short chain of steps read left to right ("user id → hash → ÷ 4 → shard"); "[hash]" is boxed. */
  z.object({ ...common, kind: z.literal('chain'), parts: z.array(z.coerce.string().trim().min(1).max(24)).min(2).max(6) }),
  /** A marker on a place in a photo, with its label; it moves with the photo when it zooms. */
  z.object({ ...common, kind: z.literal('pin'), on: z.string(), spot: z.coerce.string(), at: z.tuple([z.number(), z.number()]).optional() }),
])

export const LinkSchema = z.object({
  id,
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  color: color.optional(),
  dashed: z.boolean().default(false),
  arrow: z.boolean().default(true),
  /** A connection that does not get through: a ✗ on its middle. */
  blocked: z.boolean().optional(),
})

type ElementInput = z.infer<typeof ElementSchema> | ({ kind: 'link' } & z.infer<typeof LinkSchema>)

/**
 * An element as stored: its colour resolved to hex and the boards it appears on. An element first
 * declared on one board is carried onto later boards that refer to it, and glides to its new place.
 */
export type Element = DistributiveOmit<ElementInput, 'color'> & { color: string; boards: number[] }
export type ElementKind = Element['kind']
export type ElementOf<K extends ElementKind> = Extract<Element, { kind: K }>

export const ANIMATED_PROPS = ['x', 'y', 'rotation', 'scale', 'opacity', 'draw', 'color', 'value'] as const
export type AnimatedProp = (typeof ANIMATED_PROPS)[number]

export interface Visual {
  x: number
  y: number
  rotation: number
  scale: number
  opacity: number
  draw: number
  color: string
  /** What a shape shows that changes: a drawing's fill level, the lit tab. */
  value: number
}

/** An element placed by the layout engine, with its starting values. */
export type SceneElement = Element & Visual & { curve: number }

// ── Actions inside a beat ───────────────────────────────────────────────────

/** One schema per action, keyed by the field that names it. Extra fields are ignored. */
const ACTIONS = {
  show: z.object({ show: ids, fx: z.enum(['fade', 'pop', 'draw']).optional().catch(undefined) }).transform((a) => ({ type: 'show' as const, ids: a.show, fx: a.fx })),
  hide: z.object({ hide: ids }).transform((a) => ({ type: 'hide' as const, ids: a.hide })),
  focus: z.object({ focus: ids }).transform((a) => ({ type: 'focus' as const, ids: a.focus })),
  highlight: z
    .object({ highlight: ids, color: color.optional() })
    .transform((a) => ({ type: 'highlight' as const, ids: a.highlight, color: a.color ?? 'amber' })),
  pulse: z.object({ pulse: ids }).transform((a) => ({ type: 'pulse' as const, ids: a.pulse })),
  travel: z
    .object({ travel: id, along: z.string(), color: color.optional(), reverse: z.boolean().default(false) })
    .transform((a) => ({ type: 'travel' as const, token: a.travel, along: a.along, color: a.color, reverse: a.reverse })),
  /** Fills a drawing to a level (0..1, or a percentage). */
  fill: z
    .object({ fill: id, to: level.unwrap().catch(1).default(1) })
    .transform((a) => ({ type: 'fill' as const, ids: [a.fill], to: a.to })),
  /** Lights another tab, by its name or its number (from 1). */
  tab: z.object({ tab: id, to: z.union([z.number(), z.string()]) }).transform((a) => ({ type: 'tab' as const, ids: [a.tab], to: a.to })),
  /** Moves in on a place in a photo (a spot or a pin on it), or back out when no spot is named. */
  zoom: z
    .object({ zoom: id, spot: z.coerce.string().optional(), scale: z.coerce.number().min(1.2).max(4).optional().catch(undefined) })
    .transform((a) => ({ type: 'zoom' as const, ids: [a.zoom], spot: a.spot, scale: a.scale })),
}

export type Action = z.output<(typeof ACTIONS)[keyof typeof ACTIONS]>

export function parseAction(raw: unknown): Action {
  const fields = z.record(z.string(), z.unknown()).parse(raw)
  const type = (Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]).find((name) => name in fields)
  if (!type) throw new Error(`unknown action ${JSON.stringify(raw).slice(0, 60)}`)
  return ACTIONS[type].parse(fields)
}

export interface Beat {
  board: number
  say: string
  actions: Action[]
  /** Extra seconds to rest after the beat. */
  hold?: number
  /** The recorded narration; its length times the beat. Without it the browser speaks the line. */
  audio?: { url: string; seconds: number }
}

export interface Board {
  title?: string
  layout?: Layout
}

export interface Key {
  el: string
  prop: AnimatedProp
  t: number
  v: number | string
  ease: 'smooth' | 'linear'
}

export interface Cue {
  t: number
  text: string
  /** URL of the recorded line, if any. */
  audio?: string
}

export interface Scene {
  version: typeof SCENE_VERSION
  boards: Board[]
  elements: Element[]
  beats: Beat[]
  /** The voice the beats' audio was recorded with. */
  voice?: string
  /** The stage's shape; landscape when unset (every lesson made before formats existed). */
  format?: Format
  /** How it is drawn; chalk when unset. Changes nothing about layout or timing. */
  look?: Look
  /** Who it is for: sets the voice's speed and the rest after each step; "some" when unset. */
  level?: Level
  /** Keyframes edited in Theatre Studio; when present they replace the ones derived from the beats. */
  keys?: Key[]
  /** Derived from the beats by finalizeScene, kept for the player and transcript. */
  cues: Cue[]
  duration: number
  /** Questions asked when the chapter ends, to check its main idea. Learners' answers are counted per question id. */
  quiz?: Question[]
}

/** A multiple-choice question at the end of a chapter. */
export interface Question {
  /** Stable within the chapter (q1, q2…), so answers keep counting when the question is edited. */
  id: string
  ask: string
  choices: string[]
  /** Index of the right choice. */
  answer: number
  /** One sentence on why it is right, shown after answering. */
  why?: string
}

/** Questions per chapter: enough to check the idea, few enough that people answer them. */
export const QUESTIONS_PER_CHAPTER = 2

export const QuestionSchema = z
  .object({
    ask: z.string().trim().min(1).max(300),
    choices: z.array(z.string().trim().min(1).max(160)).min(2).max(4),
    answer: z.number().int().min(0),
    why: z.string().trim().max(300).optional(),
  })
  .refine((q) => q.answer < q.choices.length, { message: 'the answer must be one of the choices' })

// ── Ops ─────────────────────────────────────────────────────────────────────

const BoardSchema = z.object({ title: z.string().optional(), layout: z.enum(LAYOUTS).optional().catch(undefined) })
const BeatSchema = z.object({
  say: z.string().min(1),
  do: z.array(z.unknown()).default([]),
  hold: z.number().min(0).max(10).optional(),
})

export type SceneOp =
  | ({ op: 'board' } & z.infer<typeof BoardSchema>)
  | { op: 'el'; element: z.infer<typeof ElementSchema> }
  | { op: 'link'; link: z.infer<typeof LinkSchema> }
  | ({ op: 'beat' } & z.infer<typeof BeatSchema>)
  | ({ op: 'question' } & z.infer<typeof QuestionSchema>)
  | { op: 'ignore' }

export function parseOp(raw: unknown): SceneOp {
  const { op, ...rest } = z.object({ op: z.string() }).passthrough().parse(raw)
  switch (op) {
    case 'board':
      return { op, ...BoardSchema.parse(rest) }
    case 'el':
    case 'box':
    case 'circle':
    case 'icon':
    case 'text': {
      // Models use the kind as the op, invent kinds, and declare links as elements.
      const written = op === 'el' ? rest.kind : op
      const kind = normalizeKind(written, rest)
      if (kind === 'link') return { op: 'link', link: LinkSchema.parse(rest) }
      const fields = String(written).toLowerCase() === 'window' && !rest.style ? { ...rest, style: 'window' } : rest
      try {
        return { op: 'el', element: ElementSchema.parse(normalizeFields(kind, fields)) }
      } catch (error) {
        // Something it could not read (a field of the wrong shape): keep the thing, as a labelled card.
        const label = [fields.label, fields.text, fields.title].find((value) => typeof value === 'string' && value.trim())
        const box = label ? ElementSchema.safeParse({ id: fields.id, kind: 'box', label, color: fields.color, place: withPlace(fields).place }) : null
        if (box?.success) return { op: 'el', element: box.data }
        throw error
      }
    }
    case 'link':
      return { op, link: LinkSchema.parse(rest) }
    case 'beat':
      return { op, ...BeatSchema.parse(rest) }
    case 'question':
    case 'quiz':
      return { op: 'question', ...QuestionSchema.parse(rest) }
    case 'scene':
      return { op: 'ignore' } // a harmless habit from earlier formats
    default:
      throw new Error(`unknown op "${op}"`)
  }
}

const KINDS = ['box', 'circle', 'icon', 'text', 'dot', 'illustration', 'chart', 'counter', 'timeline', 'table', 'group', 'photo', 'pin', 'tabs', 'chain']

const KIND_ALIASES: Record<string, string> = {
  rect: 'box',
  rectangle: 'box',
  square: 'box',
  card: 'box',
  node: 'box',
  step: 'box',
  block: 'box',
  shape: 'box',
  ellipse: 'circle',
  oval: 'circle',
  symbol: 'icon',
  emoji: 'icon',
  image: 'illustration',
  picture: 'illustration',
  drawing: 'illustration',
  art: 'illustration',
  graph: 'chart',
  'bar-chart': 'chart',
  bars: 'chart',
  number: 'counter',
  stat: 'counter',
  statistic: 'counter',
  history: 'timeline',
  events: 'timeline',
  matrix: 'table',
  grid: 'table',
  tab: 'tabs',
  options: 'tabs',
  stepper: 'tabs',
  steps: 'chain',
  pipeline: 'chain',
  formula_steps: 'chain',
  container: 'group',
  window: 'group',
  zone: 'group',
  frame: 'group',
  area: 'group',
  region: 'group',
  label: 'text',
  note: 'text',
  caption: 'text',
  formula: 'text',
  equation: 'text',
  title: 'text',
  arrow: 'link',
  edge: 'link',
  line: 'link',
  connector: 'link',
}

/** Maps an element kind a model wrote onto one the stage knows; anything unrecognisable becomes a box. */
function normalizeKind(kind: unknown, fields: Record<string, unknown>): string {
  const name = String(kind ?? '').toLowerCase()
  // A picture the creator gave is a photo; other "images" are drawings from the library.
  if (['photo', 'image', 'picture', 'img'].includes(name) && 'image' in fields) return 'photo'
  if (['marker', 'callout', 'spot'].includes(name) && 'on' in fields) return 'pin'
  if (name === 'link' || ((KIND_ALIASES[name] === 'link' || !name) && 'from' in fields && 'to' in fields)) return 'link'
  if (KINDS.includes(name)) return name
  const alias = KIND_ALIASES[name]
  if (alias && alias !== 'link') return alias
  return 'text' in fields && !('label' in fields) ? 'text' : 'box'
}

/**
 * Accepts the field names models reach for (data, values, events, headers) and turns a drawing
 * that does not exist into the matching icon, or a labelled box, rather than losing it.
 */
function normalizeFields(kind: string, written: Record<string, unknown>): Record<string, unknown> {
  const fields = withPlace(written)
  const pick = (...names: string[]) => names.map((name) => fields[name]).find((value) => value !== undefined)
  switch (kind) {
    case 'illustration': {
      const art = String(pick('art', 'name', 'src', 'icon') ?? '')
      if (art in ILLUSTRATIONS) return { ...fields, kind, art, mark: pick('mark', 'status', 'badge'), chip: pick('chip', 'tag', 'detail'), level: pick('level', 'fill', 'full') }
      const label = fields.label ?? art.replace(/[-_]+/g, ' ')
      return art in ICONS ? { ...fields, kind: 'icon', icon: art, label, size: 96 } : { ...fields, kind: 'box', label }
    }
    case 'icon': {
      // An icon the app does not have: one from the full Lucide set, the drawing of that name, or a card with its label.
      const name = String(pick('icon', 'name') ?? '')
      const found = iconFields(name)
      if (found.icon) return { ...fields, kind, ...found, mark: pick('mark', 'status', 'badge'), chip: pick('chip', 'tag', 'detail') }
      const label = fields.label ?? name.replace(/[-_]+/g, ' ')
      return name in ILLUSTRATIONS ? { ...fields, kind: 'illustration', art: name, label } : { ...fields, kind: 'box', icon: undefined, label }
    }
    case 'chart':
      return { ...fields, kind, bars: pick('bars', 'data', 'values', 'items') }
    case 'timeline':
      return { ...fields, kind, points: pick('points', 'events', 'items', 'moments') }
    case 'table':
      return { ...fields, kind, columns: pick('columns', 'headers', 'header', 'cols'), rows: pick('rows', 'data', 'cells') }
    case 'group':
      return { ...fields, kind, contains: pick('contains', 'members', 'children', 'items', 'ids') }
    case 'tabs':
      return { ...fields, kind, items: pick('items', 'tabs', 'options', 'labels'), current: pick('current', 'active', 'selected') }
    case 'chain':
      return { ...fields, kind, parts: pick('parts', 'steps', 'items') }
    case 'box':
    case 'circle':
      // A card keeps an icon it can draw, and loses one it cannot rather than the whole card.
      return { ...fields, kind, icon: undefined, glyph: undefined, ...iconFields(fields.icon), mark: pick('mark', 'status', 'badge'), chip: pick('chip', 'tag', 'detail') }
    default:
      return { ...fields, kind, mark: pick('mark', 'status', 'badge'), chip: pick('chip', 'tag', 'detail') }
  }
}

/** Reads {"below":"db"} and its variants into place: {side, of}. Labels inside ("labelAt") are not places. */
function withPlace(fields: Record<string, unknown>): Record<string, unknown> {
  if (fields.place !== undefined) return fields
  for (const [key, value] of Object.entries(fields)) {
    const side = SIDE_WORDS[key.toLowerCase().replace(/[\s-]+/g, '_')] ?? SIDE_WORDS[key.toLowerCase()]
    if (side && typeof value === 'string' && value.trim()) {
      const { [key]: _, ...rest } = fields
      return { ...rest, place: { side, of: value.trim() } }
    }
  }
  return fields
}

export function describeError(error: unknown): string {
  if (error instanceof ZodError) return error.issues.map((i) => `${i.path.join('.') || 'line'}: ${i.message}`).join('; ')
  return error instanceof Error ? error.message : String(error)
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
