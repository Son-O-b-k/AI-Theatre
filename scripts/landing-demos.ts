// Builds the landing page's demo lessons from src/landing/demos.ts: checks their layout, records
// their narration with the app's own voice, and writes src/landing/demos.json plus the clips in
// public/landing/. Run `npm run landing:demos` after changing a demo.
//
//   npm run landing:demos              build
//   npm run landing:demos -- --frames=<folder>  also draw the end of every board there, to look over

import { spawnSync } from 'node:child_process'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { checkScene } from '../src/scene/check'
import { compile } from '../src/scene/compile'
import { applyOp, emptyScene, finalizeScene } from '../src/scene/scene'
import { parseOp, stageOf, type Scene } from '../src/scene/schema'
import { toTheatreState } from '../src/scene/theatre'
import { withNarration } from '../src/narration'
import { DEMOS } from '../src/landing/demos'
import { clipFile, speak } from '../server/speech'
import { renderFrames, FPS } from '../server/exports/frames'
import { stageFonts } from '../server/exports/fonts'

const VOICE = 'af_heart'
/** Calm and clear, a little slower than the voice's own pace. */
const SPEED = 0.9
const CLIPS = 'public/landing'
const frames = process.argv.find((arg) => arg.startsWith('--frames='))?.slice('--frames='.length)

await rm(CLIPS, { recursive: true, force: true })
await mkdir(CLIPS, { recursive: true })

const built: { question: string; tag: string; scene: Scene }[] = []
for (const demo of DEMOS) {
  const problems: string[] = []
  let scene: Scene = { ...emptyScene(), ...(demo.look && { look: demo.look }) }
  for (const line of demo.lines) scene = applyOp(scene, parseOp(line), (warning) => problems.push(warning))
  scene = finalizeScene(scene, (warning) => problems.push(warning))
  problems.push(...checkScene(compile(scene)).filter((issue) => !issue.startsWith('nothing changes')))
  if (problems.length) throw new Error(`"${demo.question}":\n  ${problems.join('\n  ')}`)

  // Each line recorded, then kept as a small AAC file (what the old example used, and every browser plays).
  const clips = new Map<string, { url: string; seconds: number }>()
  for (const beat of scene.beats) {
    const clip = await speak(beat.say, VOICE, SPEED)
    const name = basename(clip.url).replace(/\.wav$/, '.m4a')
    const made = spawnSync(ffmpegInstaller.path, ['-y', '-loglevel', 'error', '-i', clipFile(basename(clip.url)), '-c:a', 'aac', '-b:a', '64k', join(CLIPS, name)])
    if (made.status !== 0) throw new Error(made.stderr.toString())
    clips.set(beat.say, { url: `/landing/${name}`, seconds: clip.seconds })
  }
  scene = withNarration(scene, VOICE, clips)
  built.push({ question: demo.question, tag: demo.tag, scene })
  console.log(`${demo.question}  ${scene.duration}s, ${scene.beats.length} lines`)
}

await writeFile('src/landing/demos.json', `${JSON.stringify(built)}\n`)
console.log(`Wrote src/landing/demos.json and ${(await readdir(CLIPS)).length} clips in ${CLIPS}/`)

if (frames) {
  const out = frames
  await mkdir(out, { recursive: true })
  for (const [d, { scene }] of built.entries()) {
    const resolved = compile(scene)
    const titles = resolved.keys.filter((k) => k.el.startsWith('title-') && k.prop === 'opacity' && k.v === 1).map((k) => k.t).sort((a, b) => a - b)
    const moments = titles.map((_, i) => (titles[i + 1] ?? resolved.duration) - 0.4)
    const { width, height } = stageOf(scene.format)
    for (const [b, t] of moments.entries()) {
      const frame = Math.round(t * FPS)
      await renderFrames({
        chapters: [{ scene, theatreState: toTheatreState(resolved) }],
        brand: null,
        captions: false,
        fontFiles: await stageFonts(),
        images: {},
        from: frame,
        to: frame + 1,
        onFrame: async (pixels) => {
          const raw = join(out, `d${d + 1}b${b + 1}.rgba`)
          await writeFile(raw, pixels)
          spawnSync(ffmpegInstaller.path, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', raw, raw.replace('.rgba', '.png')])
          await rm(raw)
        },
        onProgress: () => {},
      })
    }
  }
  console.log(`Drew the end of every board into ${out}/`)
}
