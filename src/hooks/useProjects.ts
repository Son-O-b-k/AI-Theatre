import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProjectSummary } from '../../shared/protocol'
import { api } from '../api'
import { chapterCopy, lessonFormat, newProject, shortId, type Project } from '../project'

const SAVE_DELAY_MS = 500

/** The open project, kept in React state and saved to the server shortly after each change. */
export function useProjects(onError: (error: unknown) => void) {
  const [summaries, setSummaries] = useState<ProjectSummary[]>([])
  const [project, setProject] = useState<Project | null>(null)
  const latest = useRef<Project | null>(null)
  const dirty = useRef(false)

  const refresh = useCallback(() => api.projects().then(setSummaries).catch(onError), [onError])

  const flush = useCallback(async () => {
    if (!dirty.current || !latest.current) return
    dirty.current = false
    await api.saveProject(latest.current)
    await refresh()
  }, [refresh])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    latest.current = project
    if (!dirty.current) return
    const timer = setTimeout(() => flush().catch(onError), SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [project, flush, onError])

  // `latest` is updated here, not after the next render, so a save right after an update (flush)
  // writes the change instead of the project as it was.
  const update = useCallback((change: (project: Project) => Project) => {
    const current = latest.current
    if (!current) return
    const next = { ...change(current), updatedAt: new Date().toISOString() }
    latest.current = next
    dirty.current = true
    setProject(next)
  }, [])

  const show = useCallback(
    async (next: Project | null) => {
      await flush()
      latest.current = next
      setProject(next)
    },
    [flush],
  )

  const open = useCallback(async (id: string) => show(await api.project(id)), [show])
  const close = useCallback(() => show(null), [show])

  const create = useCallback(
    async (name: string, from?: Project) => {
      const project = from ? { ...from, id: shortId(), name } : newProject(name)
      await api.saveProject(project)
      await show(project)
      await refresh()
      return project
    },
    [show, refresh],
  )

  const remove = useCallback(
    async (id: string) => {
      await api.deleteProject(id)
      if (latest.current?.id === id) {
        dirty.current = false
        await show(null)
      }
      await refresh()
    },
    [show, refresh],
  )

  /**
   * Copies a chapter of the open lesson to the end of another lesson, or into a new lesson (null) of
   * the same shape and style. The open lesson stays open. Answers with the name of the lesson it went to.
   */
  const copyChapter = useCallback(
    async (outputId: string, targetId: string | null, newName: string) => {
      const source = latest.current
      const output = source?.outputs.find((o) => o.id === outputId)
      if (!source || !output) return null
      await flush()
      const target: Project = targetId
        ? await api.project(targetId)
        : { ...newProject(newName), format: lessonFormat(source), look: source.look, level: source.level, language: source.language }
      const name = output.audio?.url.split('/').pop()
      const audioUrl = name ? (await api.copyAsset(target.id, source.id, name)).url : undefined
      const copy = chapterCopy(output, target, audioUrl)
      await api.saveProject({ ...target, outputs: [...target.outputs, copy], updatedAt: new Date().toISOString() })
      await refresh()
      return target.name
    },
    [flush, refresh],
  )

  return { summaries, project, open, close, create, remove, update, flush, copyChapter }
}
