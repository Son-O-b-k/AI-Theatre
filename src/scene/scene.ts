import { LESSON_RULES } from '../../content/lesson-rules'
import { compile } from './compile'
import { hasShapeLabel, LABEL_SIZE, labelPosition } from './geometry'
import { textWidth } from './text'
import { THEME, toHex } from './palette'
import { describeError, parseAction, SCENE_VERSION, SIDE_FIELDS, type Action, type Side, type Element, type ElementKind, type Question, type Scene, type SceneOp, QUESTIONS_PER_CHAPTER } from './schema'

type Warn = (message: string) => void

const DEFAULT_COLOR: Record<ElementKind, string> = {
  box: 'blue',
  circle: 'purple',
  icon: 'sky',
  dot: 'amber',
  text: THEME.text,
  link: 'slate',
  illustration: 'white',
  chart: 'blue',
  counter: 'amber',
  timeline: 'teal',
  table: 'sky',
  group: 'slate',
  photo: 'slate',
  pin: 'amber',
  tabs: 'amber',
  chain: 'white',
}

/** Things that take a place in a board's layout (notes stack underneath, tokens travel, groups frame). */
const isShape = (el: Element) => el.kind !== 'text' && el.kind !== 'link' && el.kind !== 'dot' && el.kind !== 'group' && el.kind !== 'pin'

const LABEL_PADDING = 36
const MAX_BOX_WIDTH = 360
const MAX_CIRCLE_RADIUS = 110

export const emptyScene = (): Scene => ({ version: SCENE_VERSION, boards: [], elements: [], beats: [], cues: [], duration: 0 })

/**
 * Applies one streamed op. Models write in a loose order, so this is forgiving:
 * - an element from an earlier board that is mentioned again is carried onto the current board;
 * - a link may arrive before its ends (finalizeScene drops it if they never do);
 * - anything that cannot be used is reported through `warn` and skipped, the rest is kept.
 */
export function applyOp(scene: Scene, op: SceneOp, warn: Warn): Scene {
  if (op.op === 'question') {
    const quiz = scene.quiz ?? []
    if (quiz.length >= QUESTIONS_PER_CHAPTER) {
      warn(`question skipped: a chapter has at most ${QUESTIONS_PER_CHAPTER} questions`)
      return scene
    }
    const { op: _, ...question } = op
    return { ...scene, quiz: [...quiz, { id: nextQuestionId(quiz), ...question }] }
  }
  // Elements and beats need a board; models sometimes start without one.
  let s: Scene = scene.boards.length > 0 || op.op === 'board' ? scene : { ...scene, boards: [{}] }
  let board = Math.max(0, s.boards.length - 1)

  switch (op.op) {
    case 'ignore':
      return scene

    case 'board':
      return { ...s, boards: [...s.boards, { title: op.title, layout: op.layout }] }

    case 'el': {
      // A full board continues on a new one with the same title, so no board gets crowded.
      const declared = find(s, op.element.id)
      const full = s.elements.filter((el) => el.boards.includes(board) && isShape(el)).length >= LESSON_RULES.shapesPerBoard.max
      if (full && op.element.kind !== 'text' && op.element.kind !== 'group' && !declared?.boards.includes(board)) {
        s = { ...s, boards: [...s.boards, { ...s.boards[board] }] }
        board += 1
      }
      const previous = find(s, op.element.id)
      const boards = previous ? union(previous.boards, board) : [board]
      // Dots are travel tokens. One the AI declares itself is a thing to look at: lay it out as a circle.
      const element = op.element.kind === 'dot' ? { ...op.element, kind: 'circle' as const, r: Math.max(op.element.r, 28) } : op.element
      const color = toHex(element.color ?? DEFAULT_COLOR[element.kind])
      // A pin is drawn on its photo, so the photo comes onto the board with it.
      if (element.kind === 'pin') s = carry(s, element.on, board)
      const accent = element.kind === 'illustration' && element.accent ? { accent: toHex(element.accent) } : {}
      return upsert(s, fitLabel({ ...element, ...accent, color, boards } as Element))
    }

    case 'link': {
      for (const end of [op.link.from, op.link.to]) s = carry(s, end, board)
      const previous = find(s, op.link.id)
      const boards = previous ? union(previous.boards, board) : [board]
      return upsert(s, { ...op.link, kind: 'link', color: toHex(op.link.color ?? DEFAULT_COLOR.link), boards })
    }

    case 'beat': {
      if (s.beats.length >= LESSON_RULES.beats.max) {
        warn(`beat skipped: a chapter has at most ${LESSON_RULES.beats.max} beats`)
        return s
      }
      const actions: Action[] = []
      for (const raw of op.do) {
        let action: Action
        try {
          action = parseAction(raw)
        } catch (error) {
          warn(`action skipped (${describeError(error)})`)
          continue
        }
        if (action.type === 'travel') {
          if (find(s, action.along)?.kind !== 'link') {
            warn(`travel skipped: "${action.along}" is not a link`)
            continue
          }
          s = carry(s, action.along, board)
          // Tokens are created on first use, so the AI does not have to declare them. Travelling a
          // shape (rather than a token) sends a token in that shape's colour instead.
          const named = find(s, action.token)
          const token = named && named.kind !== 'dot' ? `${action.token}-token` : action.token
          const color = action.color ?? (named && named.kind !== 'dot' ? named.color : undefined)
          s = find(s, token)
            ? carry(s, token, board)
            : upsert(s, { id: token, kind: 'dot', r: 10, color: toHex(color ?? DEFAULT_COLOR.dot), boards: [board] })
          actions.push({ ...action, token })
          continue
        }
        for (const id of action.ids) s = find(s, id) ? carry(s, id, board) : standIn(s, id, board, warn)
        actions.push(action)
      }
      return { ...s, beats: [...s.beats, { board, say: op.say, actions, hold: op.hold }] }
    }
  }
}

const find = (scene: Scene, id: string) => scene.elements.find((el) => el.id === id)

/**
 * A box for something the AI used but never declared. The narration usually names it ("cat"),
 * so a labelled box is a better outcome than an empty spot on the board.
 */
function standIn(scene: Scene, id: string, board: number, warn: Warn): Scene {
  warn(`"${id}" was used but never declared; drawn as a box`)
  const label = id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
  return upsert(scene, fitLabel({ id, kind: 'box', label, w: 170, h: 110, color: toHex(DEFAULT_COLOR.box), boards: [board] }))
}
const union = (boards: number[], board: number) => (boards.includes(board) ? boards : [...boards, board])

/** Puts an existing element (and, for a link, its ends) on `board` too. */
function carry(scene: Scene, id: string, board: number): Scene {
  const el = find(scene, id)
  if (!el || el.boards.includes(board)) return scene
  let s = upsert(scene, { ...el, boards: [...el.boards, board] })
  if (el.kind === 'link') for (const end of [el.from, el.to]) s = carry(s, end, board)
  if (el.kind === 'pin') s = carry(s, el.on, board)
  return s
}

/** Grows a box or circle so a label written inside it fits. */
export function fitLabel(el: Element): Element {
  if (!hasShapeLabel(el) || labelPosition(el) !== 'inside') return el
  const needed = textWidth(el.label!, LABEL_SIZE) + LABEL_PADDING
  if (el.kind === 'box') return { ...el, w: Math.min(MAX_BOX_WIDTH, Math.max(el.w, needed)) }
  if (el.kind === 'circle') return { ...el, r: Math.min(MAX_CIRCLE_RADIUS, Math.max(el.r, needed / 2)) }
  return el
}

function upsert(scene: Scene, element: Element): Scene {
  const index = scene.elements.findIndex((el) => el.id === element.id)
  if (index === -1) return { ...scene, elements: [...scene.elements, element] }
  const elements = [...scene.elements]
  elements[index] = element
  return { ...scene, elements }
}

/**
 * Finishes a streamed scene. Link ends that were never declared get stand-in boxes; a link whose
 * ends ended up on other boards is dropped (with the actions that used it). Then the narration
 * timing and length are derived and stored.
 */
export function finalizeScene(input: Scene, warn: Warn = () => {}): Scene {
  let scene = input
  for (const link of input.elements) {
    if (link.kind !== 'link') continue
    for (const end of [link.from, link.to]) if (!find(scene, end)) scene = standIn(scene, end, link.boards[0], warn)
  }
  const onBoard = (id: string, board: number) => find(scene, id)?.boards.includes(board)
  const dropped = new Set<string>()
  const elements = scene.elements.flatMap((el): Element[] => {
    if (el.kind !== 'link') return [el]
    const boards = el.boards.filter((board) => onBoard(el.from, board) && onBoard(el.to, board))
    if (boards.length === el.boards.length) return [el]
    if (boards.length === 0) {
      warn(`link "${el.id}" dropped: "${el.from}" and "${el.to}" are not on the same board`)
      dropped.add(el.id)
      return []
    }
    return [{ ...el, boards }]
  })
  const beats = scene.beats.map((beat) => ({
    ...beat,
    actions: beat.actions.flatMap((action): Action[] => {
      if (action.type === 'travel') return dropped.has(action.along) ? [] : [action]
      const ids = action.ids.filter((id) => !dropped.has(id))
      return ids.length ? [{ ...action, ids }] : []
    }),
  }))
  const pruned = withGroupMembers({ ...scene, elements, beats }, warn)
  const { cues, duration } = compile(pruned)
  return { ...pruned, cues, duration }
}

/**
 * A group frames shapes, so they appear wherever it does. Members that are not shapes (or were never
 * declared) are dropped, and so is a group left with nothing to frame.
 */
function withGroupMembers(input: Scene, warn: Warn): Scene {
  let scene = input
  for (const group of input.elements) {
    if (group.kind !== 'group') continue
    const contains = group.contains.filter((id) => {
      const member = find(scene, id)
      if (member && isShape(member)) return true
      warn(`group "${group.id}": "${id}" is not a shape on its board, left out`)
      return false
    })
    if (contains.length === 0) {
      scene = { ...scene, elements: scene.elements.filter((el) => el.id !== group.id) }
      continue
    }
    scene = upsert(scene, { ...group, contains })
    for (const board of group.boards) for (const id of contains) scene = carry(scene, id, board)
  }
  return scene
}

/** An id no question of the chapter has had, so answers to an earlier question are never counted for a new one. */
export function nextQuestionId(quiz: Question[]): string {
  const used = quiz.map((q) => Number(q.id.replace(/^q/, ''))).filter(Number.isFinite)
  return `q${Math.max(0, ...used) + 1}`
}

/**
 * The questions of a rewritten chapter, numbered on from the ones it had: a question asked the same
 * way keeps its id (and its answers); a new one gets an id never used, so old answers don't count for it.
 */
export function carryQuestionIds(before: Question[] | undefined, after: Question[] | undefined): Question[] | undefined {
  if (!after) return after
  const kept: Question[] = []
  let all = [...(before ?? [])]
  for (const question of after) {
    const same = before?.find((q) => q.ask.trim().toLowerCase() === question.ask.trim().toLowerCase() && !kept.some((k) => k.id === q.id))
    const id = same ? same.id : nextQuestionId(all)
    const next = { ...question, id }
    all = [...all, next]
    kept.push(next)
  }
  return kept
}

/** The inverse of parsing: shows the AI the current scene when refining it. */
export function sceneToLines(scene: Scene): string {
  const lines: unknown[] = []
  scene.boards.forEach((board, index) => {
    lines.push({ op: 'board', ...board })
    // Every element is listed on each board it appears on; repeating a declaration carries it over.
    for (const el of scene.elements.filter((e) => e.boards.includes(index))) {
      if (el.kind === 'dot') continue // created by travel actions
      const { boards: _, ...fields } = el
      if (el.kind === 'link') lines.push({ op: 'link', ...omitKind(fields) })
      else {
        const { place, ...rest } = fields as typeof fields & { place?: { side: Side; of: string } }
        lines.push({ op: 'el', ...rest, ...(place && { [SIDE_FIELDS[place.side]]: place.of }) })
      }
    }
    for (const beat of scene.beats.filter((b) => b.board === index)) {
      lines.push({ op: 'beat', say: beat.say, do: beat.actions.map(toWritten), ...(beat.hold && { hold: beat.hold }) })
    }
  })
  for (const { id: _, ...question } of scene.quiz ?? []) lines.push({ op: 'question', ...question })
  return lines.map((line) => JSON.stringify(line)).join('\n')
}

const omitKind = ({ kind: _, ...rest }: { kind: string }) => rest

/** An action in the compact form the AI writes. */
function toWritten(action: Action): Record<string, unknown> {
  const one = (ids: string[]) => (ids.length === 1 ? ids[0] : ids)
  switch (action.type) {
    case 'show':
      return { show: one(action.ids), ...(action.fx && { fx: action.fx }) }
    case 'highlight':
      return { highlight: one(action.ids), color: action.color }
    case 'travel':
      return { travel: action.token, along: action.along, ...(action.color && { color: action.color }), ...(action.reverse && { reverse: true }) }
    case 'zoom':
      return { zoom: action.ids[0], ...(action.spot && { spot: action.spot }), ...(action.scale && { scale: action.scale }) }
    case 'fill':
      return { fill: action.ids[0], to: action.to }
    case 'tab':
      return { tab: action.ids[0], to: action.to }
    default:
      return { [action.type]: one(action.ids) }
  }
}
