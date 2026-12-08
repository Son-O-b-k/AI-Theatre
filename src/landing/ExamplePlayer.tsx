import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { compile } from '../scene/compile'
import type { Scene } from '../scene/schema'
import { toTheatreState } from '../scene/theatre'
import { mountScene } from '../stage/mount'
import { Player } from '../stage/Player'
import { SvgStage } from '../stage/SvgStage'
import { cx } from '../components/ui/cx'
import demos from './demos.json'

interface Demo {
  question: string
  tag: string
  scene: Scene
}

const DEMOS = demos as unknown as Demo[]
/** The pause on a finished demo before the next one starts. */
const BETWEEN = 1800

/**
 * Real lessons playing on the landing page, one after another: muted with captions until the
 * visitor turns the sound on (browsers block sound before a click), and only while on screen.
 * They are written by hand in the app's own scene language (src/landing/demos.ts) and drawn by
 * the same stage as the app, with the app's recorded voice.
 */
export function ExamplePlayer() {
  const hostRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<Player | null>(null)
  const visible = useRef(false)
  const soundRef = useRef(false)
  /** Showing a finished frame as a still picture (reduced motion), until the visitor presses play. */
  const posterRef = useRef(false)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(false)
  const [caption, setCaption] = useState<string | null>(null)
  const [shown, setShown] = useState(true)
  const demo = DEMOS[index]

  useEffect(() => {
    const host = hostRef.current!
    const stage = new SvgStage(host)
    const resolved = compile(demo.scene)
    stage.render(resolved)
    const mounted = mountScene(`Landing demo ${index + 1}`, resolved, toTheatreState(resolved), stage)
    let next: ReturnType<typeof setTimeout> | undefined
    const player = new Player(
      mounted.sheet.sequence,
      demo.scene.cues,
      {
        onCue: (cue) => setCaption(cue === null ? null : demo.scene.cues[cue].text),
        onPlayingChange: setPlaying,
        onTime: () => {},
        onEnded: () => {
          next = setTimeout(() => {
            setShown(false)
            next = setTimeout(() => setIndex((current) => (current + 1) % DEMOS.length), 280)
          }, BETWEEN)
        },
      },
      mounted.sheet.project.ready,
    )
    player.setNarration(soundRef.current)
    playerRef.current = player
    setCaption(null)
    setShown(true)

    // Plays only while on screen, so it never runs (or talks) out of sight. Visitors who asked
    // their system for less motion start it themselves.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches && index === 0
    if (still) {
      // The first board complete: as its last line finishes, before the next board comes in.
      const last = demo.scene.beats.filter((beat) => beat.board === 0).length - 1
      const at = demo.scene.cues[last].t + (demo.scene.beats[last].audio?.seconds ?? 3)
      posterRef.current = true
      mounted.sheet.project.ready.then(() => posterRef.current && player.seek(at))
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible.current = entry.isIntersecting
        if (!entry.isIntersecting) player.pause()
        else if (!still) player.play()
      },
      { threshold: 0.4 },
    )
    observer.observe(host)

    return () => {
      clearTimeout(next)
      observer.disconnect()
      player.dispose()
      mounted.dispose()
      stage.destroy()
      playerRef.current = null
    }
  }, [index, demo])

  /** Play or pause; the first play after a still picture starts the lesson from its beginning. */
  const toggle = () => {
    const player = playerRef.current
    if (!player) return
    if (posterRef.current) {
      posterRef.current = false
      player.seek(0)
      player.play()
    } else player.toggle()
  }

  const toggleSound = () => {
    soundRef.current = !sound
    playerRef.current?.setNarration(!sound)
    setSound(!sound)
    if (!sound && !playing) toggle()
  }

  const choose = (i: number) => {
    if (i === index) return playerRef.current?.seek(0)
    setShown(false)
    setTimeout(() => setIndex(i), 200)
  }

  /** Play and sound: over the board on a wide screen, under it on a phone (`page`). */
  const controls = (page: boolean) => (
    <>
      <StageButton page={page} label={playing ? 'Pause' : 'Play'} onClick={toggle}>
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
      </StageButton>
      <StageButton page={page} label={sound ? 'Mute the narration' : 'Hear the narration'} onClick={toggleSound}>
        {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
        {!sound && <span className="pr-1 text-xs font-medium">Sound on</span>}
      </StageButton>
    </>
  )

  return (
    <figure>
      <div className="relative aspect-video overflow-hidden rounded-xl bg-board shadow-2xl ring-1 shadow-ink/25 ring-ink/10">
        <div
          ref={hostRef}
          className={cx('absolute inset-0 transition-opacity duration-300 [&_svg]:size-full', shown ? 'opacity-100' : 'opacity-0')}
          onClick={toggle}
        />
        {/* On a phone the board is small: its tag, controls and captions go below it instead of over it. */}
        <p className="pointer-events-none absolute top-4 left-4 rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold tracking-wide text-chalk/90 ring-1 ring-white/15 max-sm:hidden">
          {demo.tag}
        </p>
        {caption && shown && (
          <p className="pointer-events-none absolute bottom-[5%] left-1/2 w-max max-w-[86%] -translate-x-1/2 rounded-md bg-black/65 px-3 py-1.5 text-center text-[clamp(13px,1.5vw,17px)] leading-snug font-medium text-balance text-chalk max-sm:hidden">
            {caption}
          </p>
        )}
        <div className="absolute top-4 right-4 flex gap-1.5 max-sm:hidden">{controls(false)}</div>
      </div>
      <div className="mt-2.5 sm:hidden">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wide text-dim">{demo.tag}</span>
          <span className="flex gap-1.5">{controls(true)}</span>
        </div>
        <p className="mt-2 min-h-[4.5em] text-[14px] leading-snug text-ink" aria-live="polite">
          {shown ? caption : null}
        </p>
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px] text-dim">
        <span>
          <span className="font-serif font-semibold text-ink italic">Plate {index + 1}.</span> Asked: <em className="text-ink">“{demo.question}”</em>
        </span>
        <span className="flex items-center gap-1" role="group" aria-label="Example lessons">
          {DEMOS.map((d, i) => (
            <button
              key={d.question}
              onClick={() => choose(i)}
              aria-label={`Play example ${i + 1}: ${d.question}`}
              aria-current={i === index}
              className="grid size-6 cursor-pointer place-items-center rounded-full"
            >
              <span className={cx('block h-1.5 rounded-full transition-all duration-300', i === index ? 'w-5 bg-ink' : 'w-1.5 bg-ink/25 hover:bg-ink/50')} />
            </button>
          ))}
        </span>
      </figcaption>
    </figure>
  )
}

function StageButton({ label, onClick, page, children }: { label: string; onClick(): void; page: boolean; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cx(
        'flex h-8 min-w-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 transition',
        page ? 'bg-ink text-canvas hover:bg-ink/85' : 'bg-black/55 text-chalk ring-1 ring-white/15 hover:bg-black/75',
      )}
    >
      {children}
    </button>
  )
}
