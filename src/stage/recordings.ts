// The narration's recordings, played through a single audio element for the whole page.
//
// Phone browsers that run inside apps (Pi Browser and other Android web views) only let an
// audio element make sound once a tap has started it, and they cap how many media elements a
// page may load. One element, unlocked by the viewer's first tap on Play, keeps speaking from
// line to line and from chapter to chapter. Recordings are fetched a few lines ahead, so a
// slow connection loads what is needed next rather than the whole lesson at once.

/** How many lines ahead are loaded while one plays. */
const AHEAD = 4
/** Loaded recordings kept in memory; older ones are let go. */
const KEEP = 80
/** 10 ms of silence: played on a tap, it unlocks the element for the lines that follow. */
const SILENCE =
  'data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=='

export interface Speech {
  stop(): void
}

class Recordings {
  private element: HTMLAudioElement | null = null
  private unlocked = false
  /** Recording URL → the URL to play it from (in memory once loaded). */
  private readonly loaded = new Map<string, Promise<string>>()

  /** Call from a tap (the Play button): later lines may then start on their own. */
  unlock(): void {
    if (this.unlocked) return
    this.unlocked = true
    const element = this.audio()
    element.src = SILENCE
    element.play().catch(() => (this.unlocked = false))
  }

  /** Starts loading `urls` (in order, up to a few), so they play without a wait. */
  preload(urls: (string | undefined)[]): void {
    for (const url of urls.filter((u): u is string => Boolean(u)).slice(0, AHEAD)) this.load(url)
  }

  /**
   * Plays one recording. `onEnd` follows when it has been said (or could not be); `onBlocked`
   * when the browser refuses sound without a tap, so the caller can wait for one.
   */
  play(url: string, rate: number, onEnd: () => void, onBlocked: () => void): Speech {
    const element = this.audio()
    let stopped = false
    this.load(url).then((src) => {
      if (stopped) return
      element.src = src
      element.defaultPlaybackRate = element.playbackRate = rate
      element.onended = element.onerror = onEnd
      element.play().catch((error: DOMException) => {
        if (stopped) return
        if (error.name === 'NotAllowedError') {
          this.unlocked = false
          onBlocked()
        } else onEnd()
      })
    })
    return {
      stop() {
        stopped = true
        element.onended = element.onerror = null
        element.pause()
      },
    }
  }

  setRate(rate: number): void {
    if (this.element) this.element.defaultPlaybackRate = this.element.playbackRate = rate
  }

  /** Light mode: lets go of every loaded recording. */
  clear(): void {
    for (const src of this.loaded.values()) src.then(release)
    this.loaded.clear()
  }

  private audio(): HTMLAudioElement {
    this.element ??= new Audio()
    return this.element
  }

  /** In memory when it can be fetched; otherwise the element streams it from its URL. */
  private load(url: string): Promise<string> {
    let src = this.loaded.get(url)
    if (!src) {
      src = fetch(url)
        .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
        .then((blob) => URL.createObjectURL(blob))
        .catch(() => url)
      this.loaded.set(url, src)
      if (this.loaded.size > KEEP) {
        const [oldest, oldestSrc] = this.loaded.entries().next().value!
        this.loaded.delete(oldest)
        oldestSrc.then(release)
      }
    } else {
      // Recently used: keep it last in line to be let go.
      this.loaded.delete(url)
      this.loaded.set(url, src)
    }
    return src
  }
}

function release(src: string): void {
  if (src.startsWith('blob:')) URL.revokeObjectURL(src)
}

/** Shared by every player on the page, so sound unlocked once carries on into the next chapter. */
export const recordings = new Recordings()
