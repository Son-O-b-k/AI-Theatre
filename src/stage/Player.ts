// Transport for one mounted scene: play/pause/seek plus spoken narration.
// Lines are played from their recording (see recordings.ts), or read by the browser when they
// have none or in light mode.
// When a sentence is still being spoken as the next cue arrives, the timeline waits for it,
// so the visuals never run ahead of the explanation.

import { onChange, val, type ISequence } from '@theatre/core'
import type { Cue } from '../scene/schema'
import { recordings, type Speech } from './recordings'

const WORDS_PER_SECOND = 2.5
/** Larger forward steps than this between two updates are treated as a seek. */
const MAX_FRAME_STEP = 1

export interface PlayerEvents {
  /** Index of the narration line being shown, or null before the first one. */
  onCue(index: number | null): void
  onPlayingChange(playing: boolean): void
  onTime(seconds: number): void
  /** Playback reached the end (and the last sentence finished). */
  onEnded(): void
  /** Step by step: playback stopped at the end of step `index` (a narration line and its drawing). */
  onStepEnd?(index: number): void
}

/** Seeking to a step lands this far before its line, so the line is said again. */
const BEFORE_STEP = 0.05

export class Player {
  private cues: Cue[] = []
  private nextCue = 0
  private lastPosition = 0
  private playing = false
  private waitingForSpeech = false
  private endAfterSpeech = false
  private speech: Speech | null = null
  private narrate = true
  /** Pause at the end of every step, until the viewer plays on. */
  private stepByStep = false
  /** The step it paused before, so playing on says that line instead of pausing again. */
  private heldBefore: number | null = null
  /** Light mode: no recordings are downloaded; the browser reads the lines. */
  private light = false
  /** The viewer's playback speed (0.75x to 1.25x): the timeline, the recordings and the browser voice all follow it. */
  private rate = 1
  /** The lesson's own pace for the browser voice (slower for someone new); recordings already have it. */
  private voicePace = 1
  /** Bumped by every pause, so callbacks from an earlier play() can tell they are stale. */
  private generation = 0
  private audioReady: Promise<unknown> = Promise.resolve()
  private readonly unsubscribe: () => void

  constructor(
    private readonly sequence: ISequence,
    cues: Cue[],
    private readonly events: PlayerEvents,
    /** Resolves when Theatre has loaded the project; with Studio this is not instant. */
    private readonly projectReady: Promise<unknown> = Promise.resolve(),
  ) {
    this.setCues(cues)
    this.unsubscribe = onChange(sequence.pointer.position, (position) => this.onPosition(position))
  }

  get duration(): number {
    return val(this.sequence.pointer.length)
  }

  /** Cues must be sorted by time (finalizeScene does this). */
  setCues(cues: Cue[]): void {
    this.cues = cues
    this.seekCue(this.sequence.position)
  }

  /** Steps: one per narration line, from its time to the next line's. */
  get steps(): number {
    return this.cues.length
  }

  /** The step being shown, or null before the first. */
  get step(): number | null {
    return this.nextCue > 0 ? this.nextCue - 1 : null
  }

  get isPlaying(): boolean {
    return this.playing
  }

  /** Stop at the end of each step, so a learner can take it in or replay it. */
  setStepByStep(on: boolean): void {
    this.stepByStep = on
    this.heldBefore = null
  }

  /**
   * Light mode, for slow or costly connections: recordings are not downloaded (the browser's own
   * voice reads each line instead), and those already loading are dropped.
   */
  setLight(on: boolean): void {
    if (on === this.light) return
    this.light = on
    this.stopSpeech()
    if (on) recordings.clear()
  }

  /** Plays step `index` from its start. Returns false when there is no such step. */
  playStep(index: number): boolean {
    const cue = this.cues[index]
    if (!cue) return false
    this.seek(Math.max(0, cue.t - BEFORE_STEP))
    this.heldBefore = index // step by step: say this line, don't stop before it
    this.play()
    return true
  }

  /** Plays the step being shown again, from its start. */
  replayStep(): void {
    this.playStep(this.step ?? 0)
  }

  /** The step before the one shown (Replay plays this one again). False at the first step. */
  previousStep(): boolean {
    const current = this.step
    return current !== null && current > 0 && this.playStep(current - 1)
  }

  /** The next step. False at the last one. */
  nextStep(): boolean {
    return this.playStep(this.step === null ? 0 : this.step + 1)
  }

  /** Plays faster or slower from here on. */
  setRate(rate: number): void {
    if (rate === this.rate) return
    this.rate = rate
    recordings.setRate(rate)
    if (this.playing && !this.waitingForSpeech) {
      // Theatre takes the rate when playing starts: carry on from here at the new one.
      this.generation++
      this.sequence.pause()
      this.run()
    }
  }

  setVoicePace(pace: number): void {
    this.voicePace = pace
  }

  setNarration(on: boolean): void {
    this.narrate = on
    if (!on) this.stopSpeech()
  }

  /** Theatre keeps the sequence in sync with the track once it has loaded. */
  attachAudio(url: string): void {
    this.audioReady = this.sequence.attachAudio({ source: url }).catch((error) => {
      console.error(`Could not load sound ${url}`, error)
    })
  }

  /** Call from a tap where possible: that is what lets the recordings make sound on phones. */
  async play(): Promise<void> {
    if (this.playing) return
    if (this.narrate && !this.light) recordings.unlock()
    // Nothing is downloaded until the lesson plays, and then only a few lines ahead.
    this.preloadFrom(this.nextCue)
    this.setPlaying(true)
    const generation = this.generation
    await Promise.all([this.projectReady, this.audioReady])
    if (generation !== this.generation) return
    if (this.sequence.position >= this.duration - 0.01) this.sequence.position = 0
    this.run()
  }

  pause(): void {
    this.generation++
    this.setPlaying(false)
    this.waitingForSpeech = false
    this.endAfterSpeech = false
    this.sequence.pause()
    this.stopSpeech()
  }

  toggle(): void {
    if (this.playing) this.pause()
    else this.play()
  }

  seek(seconds: number): void {
    const wasPlaying = this.playing
    this.pause()
    const target = Math.min(Math.max(0, seconds), this.duration)
    this.sequence.position = target
    this.lastPosition = target
    this.heldBefore = null
    this.seekCue(target)
    if (wasPlaying) this.play()
  }

  dispose(): void {
    this.pause()
    this.unsubscribe()
  }

  private run(): void {
    const generation = this.generation
    this.sequence.play({ rate: this.rate }).then((finished) => {
      // Stale (paused since), or paused to wait for speech: neither is the end of playback.
      if (generation !== this.generation || this.waitingForSpeech) return
      this.setPlaying(false)
      if (!finished) return
      if (this.speech) this.endAfterSpeech = true
      else this.events.onEnded()
    })
  }

  private onPosition(position: number): void {
    this.events.onTime(position)
    // Normal playback advances a frame at a time; anything else is a seek (e.g. scrubbing in Studio).
    const jumped = position < this.lastPosition || position - this.lastPosition > MAX_FRAME_STEP
    this.lastPosition = position

    if (!this.playing || jumped) {
      if (jumped) this.stopSpeech()
      this.seekCue(position)
      return
    }

    const cue = this.cues[this.nextCue]
    if (!cue || position < cue.t) return

    if (this.speech) {
      this.waitingForSpeech = true
      this.sequence.pause()
      return
    }
    // Step by step: the previous step has been said and drawn; wait here for the viewer.
    if (this.stepByStep && this.nextCue > 0 && this.heldBefore !== this.nextCue) {
      const ended = this.nextCue - 1
      this.heldBefore = this.nextCue
      this.pause()
      this.sequence.position = Math.max(0, cue.t - BEFORE_STEP)
      this.lastPosition = this.sequence.position
      this.events.onStepEnd?.(ended)
      return
    }
    this.heldBefore = null
    this.say(this.nextCue++)
  }

  /** Re-syncs the cue index after a jump in time. */
  private seekCue(position: number): void {
    const next = this.cues.findIndex((cue) => cue.t >= position)
    this.nextCue = next === -1 ? this.cues.length : next
    this.events.onCue(this.nextCue > 0 ? this.nextCue - 1 : null)
  }

  /** Loads the recordings of the lines from `index` on, a few ahead. */
  private preloadFrom(index: number): void {
    if (!this.light) recordings.preload(this.cues.slice(index).map((cue) => cue.audio))
  }

  private say(index: number): void {
    this.events.onCue(index)
    if (!this.narrate) return

    const { text, audio: url } = this.cues[index]
    let speech: Speech | null = null
    const finish = () => {
      if (this.speech !== speech) return
      this.speech = null
      this.afterSpeech()
    }
    // Sound needs a tap first: hold this line, and say it when the viewer presses Play.
    const blocked = () => {
      if (this.speech !== speech) return
      this.speech = null
      this.pause()
      this.nextCue = index
      this.heldBefore = index // step by step: say this line on Play, don't stop before it
    }
    speech =
      url && !this.light
        ? recordings.play(url, this.rate, finish, blocked)
        : readAloud(text, finish, this.rate * this.voicePace)
    this.speech = speech
    this.preloadFrom(index + 1)
  }

  private stopSpeech(): void {
    const speech = this.speech
    this.speech = null
    speech?.stop()
    this.afterSpeech()
  }

  private afterSpeech(): void {
    if (this.endAfterSpeech) {
      this.endAfterSpeech = false
      this.events.onEnded()
    }
    if (!this.waitingForSpeech) return
    this.waitingForSpeech = false
    if (this.playing) this.run()
  }

  private setPlaying(playing: boolean): void {
    if (this.playing === playing) return
    this.playing = playing
    this.events.onPlayingChange(playing)
  }
}

function readAloud(text: string, onEnd: () => void, rate: number): Speech | null {
  if (!('speechSynthesis' in window)) return null
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.voice = bestBrowserVoice()
  utterance.rate = rate
  // Some browsers never fire `end` (no voices installed, tab in background); never wait forever.
  const fallback = setTimeout(onEnd, (text.split(/\s+/).length / WORDS_PER_SECOND / rate) * 1500 + 2000)
  utterance.onend = utterance.onerror = () => {
    clearTimeout(fallback)
    onEnd()
  }
  speechSynthesis.speak(utterance)
  return {
    stop() {
      clearTimeout(fallback)
      utterance.onend = utterance.onerror = null
      speechSynthesis.cancel()
    },
  }
}

/** The system's own default is often its most robotic voice; prefer the neural ones when installed. */
function bestBrowserVoice(): SpeechSynthesisVoice | null {
  const english = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
  const rank = (v: SpeechSynthesisVoice) =>
    /premium/i.test(v.name) ? 3 : /enhanced|natural|neural/i.test(v.name) ? 2 : /google/i.test(v.name) ? 1 : 0
  const best = english.sort((a, b) => rank(b) - rank(a))[0]
  return best && rank(best) > 0 ? best : null
}
