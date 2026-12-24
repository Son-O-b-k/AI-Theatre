// A lesson viewer without React: the share page, website embeds and SCORM packages all use it.
// It plays the chapters one after another with their recorded narration, captions and brand.
// Learners can go step by step (a step is one narration line and the drawing that goes with it),
// replay one, and switch to light mode, which downloads no recordings, for slow connections.

import type { ViewerLesson } from '../../shared/protocol'
import { brandResolved, brandTheatreState } from '../scene/brand'
import { compile } from '../scene/compile'
import { paceOf, stageOf, type Question, type Scene } from '../scene/schema'
import type { TheatreState } from '../scene/theatre'
import { theatreProjectId } from '../project'
import { mountScene, type Mounted } from '../stage/mount'
import { Player } from '../stage/Player'
import { SvgStage } from '../stage/SvgStage'
import { VIEWER_CSS } from './styles'

export interface ViewerOptions {
  /** Start playing at once (needs an earlier click for sound, as browsers require). */
  autoplay?: boolean
  /** The last chapter finished (SCORM reports completion). */
  onComplete?(): void
  /** Turns a clip or soundtrack URL into the one to load (SCORM packages use relative paths). */
  resolveUrl?(url: string): string
  /** A learner answered a question at the end of a chapter (the share page counts them for the teacher). */
  onAnswer?(chapterId: string, questionId: string, choice: number): void
}

const ICONS = {
  play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
  pause: '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/>',
  prev: '<path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor"/>',
  next: '<path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor"/>',
  replay: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 9v6l4.5-3z" fill="currentColor"/>',
  steps: '<path d="M4 6h4v12H4zM10 6h4v12h-4z" fill="currentColor"/><path d="M17 8l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  light: '<path d="M20 4C10 4 5 9 5 16c0 1.4.3 2.7.7 4M5.7 20C9 14 13 10 17 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  muted: '<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M17 9l5 5M22 9l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 13h4M13 13h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
}

/** Choices remembered on this browser. */
const LIGHT_KEY = 'atv-light'
const STEPS_KEY = 'atv-step-by-step'

function remembered(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : value === '1'
  } catch {
    return fallback
  }
}

function remember(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0')
  } catch {
    // Not remembering the choice is fine.
  }
}

/** The browser asks to save data, or the connection is very slow: start in light mode. */
function slowConnection(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return Boolean(connection?.saveData) || connection?.effectiveType === '2g' || connection?.effectiveType === 'slow-2g'
}

const svgIcon = (name: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${ICONS[name]}</svg>`
const time = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, html = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  node.innerHTML = html
  return node
}

function button(name: keyof typeof ICONS, label: string): HTMLButtonElement {
  const b = element('button', 'atv-button', svgIcon(name))
  b.type = 'button'
  b.title = label
  b.setAttribute('aria-label', label)
  return b
}

export function mountViewer(container: HTMLElement, lesson: ViewerLesson, options: ViewerOptions = {}): { destroy(): void } {
  if (!document.getElementById('atv-styles')) {
    const style = element('style', '')
    style.id = 'atv-styles'
    style.textContent = VIEWER_CSS
    document.head.append(style)
  }
  const resolveUrl = options.resolveUrl ?? ((url: string) => url)

  const root = element('div', 'atv')
  const frame = element('div', 'atv-frame')
  // A lesson has one shape; its first chapter says which.
  const { width, height } = stageOf((lesson.chapters[0]?.scene as Scene | undefined)?.format)
  frame.style.setProperty('--atv-ratio', String(width / height))
  frame.style.aspectRatio = `${width} / ${height}`
  const host = element('div', 'atv-stage')
  const caption = element('p', 'atv-caption')
  const bigPlay = element('button', 'atv-big-play', svgIcon('play'))
  bigPlay.setAttribute('aria-label', 'Play')
  const quizBox = element('div', 'atv-quiz')
  closeQuiz()
  frame.append(host, caption, bigPlay, quizBox)

  const bar = element('div', 'atv-bar')
  const play = button('play', 'Play')
  const prev = button('prev', 'Previous step')
  const replay = button('replay', 'Replay this step')
  const next = button('next', 'Next step')
  const title = element('span', 'atv-title')
  const clock = element('span', 'atv-time')
  const track = element('div', 'atv-track')
  const fill = element('div', 'atv-fill')
  track.append(fill)
  track.setAttribute('role', 'slider')
  track.setAttribute('aria-label', 'Seek')
  const stepsButton = button('steps', 'Step by step: stop after each step')
  const lightButton = button('light', 'Light mode: uses less data (the browser reads the lesson)')
  const sound = button('sound', 'Narration')
  const captionsButton = button('captions', 'Captions')
  const full = button('full', 'Fullscreen')
  full.classList.add('atv-full')
  bar.append(play, prev, replay, next, title, track, clock, stepsButton, lightButton, sound, captionsButton, full)
  root.append(frame, bar)
  container.append(root)

  const stage = new SvgStage(host)
  const chapters = lesson.chapters
  let index = 0
  let player: Player | null = null
  let mounted: Mounted | null = null
  let narrate = true
  let captions = true
  let stepByStep = remembered(STEPS_KEY, false)
  let light = remembered(LIGHT_KEY, slowConnection())
  let cues: { text: string }[] = []
  let soundtrack: HTMLAudioElement | null = null
  let ticks: HTMLElement[] = []

  const showStep = (step: number | null) => {
    const chapter = chapters[index]
    const where = chapters.length > 1 ? `${index + 1}/${chapters.length} · ${chapter.title}` : chapter.title
    title.textContent = step === null || cues.length < 2 ? where : `${where} · step ${step + 1} of ${cues.length}`
    ticks.forEach((tick, i) => tick.classList.toggle('atv-tick-on', step !== null && i <= step))
    prev.disabled = index === 0 && (step ?? 0) === 0
    // At the very end, Next is still there for the last chapter's questions until they are asked.
    next.disabled = index === chapters.length - 1 && (step ?? -1) >= cues.length - 1 && !hasQuestionsLeft(chapter)
    replay.disabled = cues.length === 0
  }
  const syncToggles = () => {
    stepsButton.classList.toggle('atv-off', !stepByStep)
    stepsButton.setAttribute('aria-pressed', String(stepByStep))
    lightButton.classList.toggle('atv-off', !light)
    lightButton.setAttribute('aria-pressed', String(light))
  }
  syncToggles()

  const show = (i: number, autoplay: boolean) => {
    closeQuiz()
    player?.dispose()
    mounted?.dispose()
    soundtrack?.pause()
    index = i
    const chapter = chapters[i]
    const scene = chapter.scene as Scene
    // Clip URLs are resolved here, so a packaged lesson plays its own copies.
    const withUrls: Scene = {
      ...scene,
      cues: scene.cues.map((cue) => (cue.audio ? { ...cue, audio: resolveUrl(cue.audio) } : cue)),
      elements: scene.elements.map((el) => (el.kind === 'photo' && el.src ? { ...el, src: resolveUrl(el.src) } : el)),
    }
    const resolved = brandResolved(compile(withUrls), lesson.brand)
    const state = brandTheatreState(chapter.theatreState as TheatreState, lesson.brand)
    stage.render(resolved)
    mounted = mountScene(theatreProjectId(chapter, Boolean(lesson.brand)), resolved, state, stage)
    cues = resolved.cues
    // A mark on the bar where each step starts.
    ticks.forEach((tick) => tick.remove())
    ticks = resolved.cues.map((cue) => {
      const tick = element('span', 'atv-tick')
      tick.style.left = `${(cue.t / (resolved.duration || 1)) * 100}%`
      track.append(tick)
      return tick
    })
    const current = (player = new Player(mounted.sheet.sequence, resolved.cues, {
      onCue: (cue) => {
        caption.textContent = cue === null ? '' : cues[cue].text
        caption.hidden = !captions || cue === null
        showStep(cue)
      },
      onPlayingChange: (playing) => {
        play.innerHTML = svgIcon(playing ? 'pause' : 'play')
        bigPlay.hidden = playing
        if (soundtrack) playing ? soundtrack.play().catch(() => {}) : soundtrack.pause()
      },
      onTime: (seconds) => {
        clock.textContent = `${time(seconds)} / ${time(resolved.duration)}`
        fill.style.width = `${(seconds / (resolved.duration || 1)) * 100}%`
      },
      onEnded: () => leaveChapter(),
    }, mounted.sheet.project.ready))
    // Light mode first, so no recording starts downloading.
    current.setLight(light)
    current.setStepByStep(stepByStep)
    current.setNarration(narrate)
    current.setVoicePace(paceOf(withUrls.level).speech)
    soundtrack = chapter.soundtrack && !light ? new Audio(resolveUrl(chapter.soundtrack)) : null
    showStep(null)
    if (autoplay) current.play()
    return mounted.sheet.project.ready.then(() => current)
  }

  function closeQuiz() {
    quizBox.hidden = true
    frame.classList.remove('atv-asking')
    frame.style.minHeight = ''
  }

  /** Chapters whose questions were asked already, so moving on again doesn't ask twice. */
  const asked = new Set<string>()

  /** A chapter's questions, without any still being written in the app (no text, or an empty choice). */
  const questionsOf = (chapter: (typeof chapters)[number]) =>
    ((chapter.scene as Scene).quiz ?? []).filter((q) => q.ask.trim() && q.choices.every((c) => c.trim()))

  const hasQuestionsLeft = (chapter: (typeof chapters)[number]) => questionsOf(chapter).length > 0 && !asked.has(chapter.id)

  /** Leaving a chapter, by reaching its end or pressing Next: its questions first, once. */
  const leaveChapter = () => {
    const chapter = chapters[index]
    if (!hasQuestionsLeft(chapter)) return carryOn()
    asked.add(chapter.id)
    ask(questionsOf(chapter), 0)
  }

  /** After a chapter (and its questions): the next one, or the end of the lesson. */
  const carryOn = () => {
    closeQuiz()
    // Step by step, a new chapter waits to be played too.
    if (index + 1 < chapters.length) show(index + 1, !stepByStep)
    else options.onComplete?.()
  }

  /** The chapter's questions, one at a time: pick a choice, see whether it was right and why. */
  const ask = (questions: Question[], at: number) => {
    const question = questions[at]
    const chapter = chapters[index]
    quizBox.replaceChildren()
    if (quizBox.hidden) {
      // Never shorter than the stage was, but taller when the question needs it.
      frame.style.minHeight = `${frame.offsetHeight}px`
      frame.classList.add('atv-asking')
    }
    quizBox.hidden = false
    const card = element('div', 'atv-quiz-card')
    const count = element('p', 'atv-quiz-count')
    count.textContent = questions.length > 1 ? `Check your understanding · ${at + 1} of ${questions.length}` : 'Check your understanding'
    const prompt = element('p', 'atv-quiz-ask')
    prompt.textContent = question.ask
    const choices = element('div', 'atv-quiz-choices')
    const after = element('div', 'atv-quiz-after')
    after.hidden = true
    const buttons = question.choices.map((text, choice) => {
      const b = element('button', 'atv-quiz-choice')
      b.type = 'button'
      b.textContent = text
      b.onclick = () => {
        buttons.forEach((other, i) => {
          other.disabled = true
          if (i === question.answer) other.classList.add('atv-right')
          else if (i === choice) other.classList.add('atv-wrong')
        })
        options.onAnswer?.(chapter.id, question.id, choice)
        const verdict = element('p', 'atv-quiz-verdict')
        verdict.textContent = choice === question.answer ? 'Right!' : 'Not quite.'
        if (question.why) verdict.append(` ${question.why}`)
        const again = element('button', 'atv-quiz-again')
        again.type = 'button'
        again.textContent = 'Watch this chapter again'
        again.onclick = () => {
          closeQuiz()
          player?.playStep(0)
        }
        const next = element('button', 'atv-quiz-next')
        next.type = 'button'
        next.textContent = at + 1 < questions.length ? 'Next question' : index + 1 < chapters.length ? 'Next chapter' : 'Finish'
        next.onclick = () => (at + 1 < questions.length ? ask(questions, at + 1) : carryOn())
        after.append(verdict, again, next)
        after.hidden = false
        next.focus()
      }
      return b
    })
    choices.append(...buttons)
    const skip = element('button', 'atv-quiz-skip')
    skip.type = 'button'
    skip.textContent = 'Skip'
    skip.onclick = carryOn
    card.append(count, prompt, choices, after, skip)
    quizBox.append(card)
  }

  play.onclick = bigPlay.onclick = () => player?.toggle()
  host.onclick = () => player?.toggle()
  // Steps run across chapters: before the first step is the previous chapter's last one.
  prev.onclick = () => {
    closeQuiz()
    if (player?.previousStep()) return
    if (index > 0) show(index - 1, false).then((p) => p.playStep(p.steps - 1))
  }
  next.onclick = () => {
    if (!quizBox.hidden) return carryOn()
    if (player?.nextStep()) return
    player?.pause()
    leaveChapter()
  }
  replay.onclick = () => {
    closeQuiz()
    player?.replayStep()
  }
  stepsButton.onclick = () => {
    stepByStep = !stepByStep
    remember(STEPS_KEY, stepByStep)
    player?.setStepByStep(stepByStep)
    syncToggles()
  }
  lightButton.onclick = () => {
    light = !light
    remember(LIGHT_KEY, light)
    player?.setLight(light)
    if (light) {
      soundtrack?.pause()
      soundtrack = null
    } else if (chapters[index]?.soundtrack) {
      soundtrack = new Audio(resolveUrl(chapters[index].soundtrack!))
      if (player?.isPlaying) soundtrack.play().catch(() => {})
    }
    syncToggles()
  }
  sound.onclick = () => {
    narrate = !narrate
    player?.setNarration(narrate)
    sound.innerHTML = svgIcon(narrate ? 'sound' : 'muted')
  }
  captionsButton.onclick = () => {
    captions = !captions
    captionsButton.classList.toggle('atv-off', !captions)
    caption.hidden = !captions || !caption.textContent
  }
  full.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen())
  const seek = (event: PointerEvent) => {
    const rect = track.getBoundingClientRect()
    player?.seek(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * (player?.duration ?? 0))
  }
  track.onpointerdown = (event) => {
    track.setPointerCapture(event.pointerId)
    seek(event)
  }
  track.onpointermove = (event) => event.buttons === 1 && seek(event)

  if (chapters.length > 0) show(0, Boolean(options.autoplay))
  else frame.append(element('p', 'atv-empty', 'This lesson has no chapters yet.'))

  return {
    destroy() {
      player?.dispose()
      mounted?.dispose()
      soundtrack?.pause()
      stage.destroy()
      root.remove()
    },
  }
}
