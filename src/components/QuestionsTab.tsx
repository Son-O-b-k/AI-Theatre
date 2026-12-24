// The Questions tab: the questions asked when each chapter ends, edited here, and how learners
// answered them on the lesson's shared link, hardest first, so a teacher sees where people struggle.

import { Check, Loader2, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { QuestionResult } from '../../shared/protocol'
import { api } from '../api'
import type { Output } from '../project'
import { nextQuestionId } from '../scene/scene'
import type { Question } from '../scene/schema'
import { chapterTitle } from './LessonPanel'
import { Button } from './ui/Button'
import { cx } from './ui/cx'

/** A chapter may have more questions written by hand than the AI writes. */
const MAX_QUESTIONS = 4
const MAX_CHOICES = 4

interface Props {
  projectId: string
  outputs: Output[]
  /** The chapter selected in the player, shown first in view. */
  selectedId: string | null
  language: string
  onSelect(id: string): void
  onChange(outputId: string, quiz: Question[]): void
  onError(error: unknown): void
}

interface Scored {
  output: Output
  index: number
  question: Question
  answered: number
  right: number
}

const share = (right: number, answered: number) => Math.round((right / answered) * 100)

/** Every chapter's questions, with the lesson's hardest ones on top. */
export function QuestionsTab({ projectId, outputs, selectedId, language, onSelect, onChange, onError }: Props) {
  const [results, setResults] = useState<QuestionResult[] | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(() => {
    if (!projectId) return
    setLoading(true)
    api
      .answers(projectId)
      .then(setResults, onError)
      .finally(() => setLoading(false))
  }, [projectId, onError])

  useEffect(load, [load])

  const resultFor = (chapterId: string, questionId: string) =>
    results?.find((r) => r.chapterId === chapterId && r.questionId === questionId) ?? null

  // Every answered question of the lesson, the ones fewest got right first.
  const scored: Scored[] = outputs
    .flatMap((o, index) =>
      (o.scene.quiz ?? []).map((question) => {
        const result = resultFor(o.id, question.id)
        return { output: o, index, question, answered: result?.answered ?? 0, right: result?.picks[question.answer] ?? 0 }
      }),
    )
    .filter((s) => s.answered > 0)
    .sort((a, b) => a.right / a.answered - b.right / b.answered || b.answered - a.answered)

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-raised/60 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold">Where learners struggle</h3>
          <Button variant="ghost" size="icon-sm" onClick={load} disabled={loading} title="Check for new answers">
            <RefreshCw className={cx('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
        {scored.length === 0 ? (
          <p className="mt-1 text-xs leading-relaxed text-dim">
            No answers yet. On the lesson's shared link, each chapter's questions are asked when it ends; the hardest ones show here first.
          </p>
        ) : (
          <ol className="mt-2 space-y-1">
            {scored.slice(0, 3).map((s) => (
              <li key={`${s.output.id}/${s.question.id}`}>
                <button
                  onClick={() => onSelect(s.output.id)}
                  className="flex w-full cursor-pointer items-start gap-2 rounded-lg p-1.5 text-left transition hover:bg-tint"
                >
                  <span className={cx('w-10 shrink-0 text-right text-[13px] font-semibold tabular-nums', rateColor(s.right, s.answered))}>
                    {share(s.right, s.answered)}%
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] leading-snug">{s.question.ask}</span>
                    <span className="block text-xs text-faint">
                      Chapter {s.index + 1} · {s.right} of {s.answered} right
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      {outputs.map((output, index) => (
        <ChapterQuestions
          key={output.id}
          output={output}
          number={index + 1}
          selected={output.id === selectedId}
          language={language}
          resultFor={(questionId) => resultFor(output.id, questionId)}
          onChange={(quiz) => onChange(output.id, quiz)}
          onError={onError}
        />
      ))}
    </div>
  )
}

/** One chapter's questions: edited in place, added by hand, or written by the AI from its narration. */
function ChapterQuestions({
  output,
  number,
  selected,
  language,
  resultFor,
  onChange,
  onError,
}: {
  output: Output
  number: number
  selected: boolean
  language: string
  resultFor(questionId: string): QuestionResult | null
  onChange(quiz: Question[]): void
  onError(error: unknown): void
}) {
  const [writing, setWriting] = useState(false)
  const section = useRef<HTMLElement>(null)
  const quiz = output.scene.quiz ?? []
  const edit = (id: string, patch: Partial<Question>) => onChange(quiz.map((q) => (q.id === id ? { ...q, ...patch } : q)))

  useEffect(() => {
    if (selected) section.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  const write = async () => {
    setWriting(true)
    try {
      const written = await api.writeQuestions(chapterTitle(output.title), output.scene.cues.map((cue) => cue.text), language)
      let all = quiz
      for (const question of written.slice(0, MAX_QUESTIONS - quiz.length)) all = [...all, { ...question, id: nextQuestionId(all) }]
      onChange(all)
    } catch (error) {
      onError(error)
    } finally {
      setWriting(false)
    }
  }

  return (
    <section ref={section} className={cx('rounded-xl p-2', selected && 'bg-accent/5 ring-1 ring-accent/25')}>
      <h3 className="px-1 text-[13px] font-semibold">
        <span className="mr-1.5 text-faint tabular-nums">{number}</span>
        {chapterTitle(output.title)}
      </h3>
      <p className="mb-2 px-1 text-xs text-faint">
        {quiz.length === 0 ? 'No questions yet.' : `${quiz.length === 1 ? 'This question is' : `These ${quiz.length} are`} asked when the chapter ends.`}
      </p>
      <ol className="space-y-3">
        {quiz.map((question, n) => (
          <QuestionCard
            key={question.id}
            number={n + 1}
            question={question}
            result={resultFor(question.id)}
            onChange={(patch) => edit(question.id, patch)}
            onDelete={() => confirm('Delete this question? Its answers are no longer counted.') && onChange(quiz.filter((q) => q.id !== question.id))}
          />
        ))}
      </ol>
      {quiz.length < MAX_QUESTIONS && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onChange([...quiz, { id: nextQuestionId(quiz), ask: '', choices: ['', ''], answer: 0 }])}>
            <Plus className="size-3.5" /> Add a question
          </Button>
          {output.scene.cues.length > 0 && (
            <Button size="sm" variant="ghost" onClick={write} disabled={writing} title="Uses a small part of a lesson credit">
              {writing ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {quiz.length === 0 ? 'Write questions with AI' : 'Write more with AI'}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

const rateColor = (right: number, answered: number) => {
  const rate = right / answered
  return rate < 0.5 ? 'text-danger' : rate < 0.75 ? 'text-amber-600' : 'text-emerald-600'
}

function QuestionCard({
  number,
  question,
  result,
  onChange,
  onDelete,
}: {
  number: number
  question: Question
  result: QuestionResult | null
  onChange(patch: Partial<Question>): void
  onDelete(): void
}) {
  const answered = result?.answered ?? 0
  const right = result?.picks[question.answer] ?? 0
  const setChoice = (i: number, text: string) => onChange({ choices: question.choices.map((c, j) => (j === i ? text : c)) })
  const removeChoice = (i: number) =>
    onChange({
      choices: question.choices.filter((_, j) => j !== i),
      answer: question.answer === i ? 0 : question.answer > i ? question.answer - 1 : question.answer,
    })
  const input = 'w-full rounded-lg border border-line bg-canvas/60 px-2.5 py-1.5 text-[13px] outline-none focus:border-accent'

  return (
    <li className="rounded-xl border border-line p-3">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-medium text-dim">
          Question {number}
          {answered > 0 && (
            <span className={cx('ml-2 font-semibold', rateColor(right, answered))}>
              {right} of {answered} right ({share(right, answered)}%)
            </span>
          )}
        </span>
        <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`Delete question ${number}`}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <textarea
        value={question.ask}
        onChange={(e) => onChange({ ask: e.target.value })}
        placeholder="The question"
        rows={2}
        maxLength={300}
        className={cx(input, 'resize-none')}
      />
      <ul className="mt-2 space-y-1.5">
        {question.choices.map((choice, i) => {
          const picks = result?.picks[i] ?? 0
          const isAnswer = i === question.answer
          return (
            <li key={i} className="flex items-center gap-1.5">
              <button
                onClick={() => onChange({ answer: i })}
                title={isAnswer ? 'The right answer' : 'Make this the right answer'}
                aria-pressed={isAnswer}
                className={cx(
                  'grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border transition',
                  isAnswer ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-line text-transparent hover:border-emerald-600',
                )}
              >
                <Check className="size-3.5" />
              </button>
              <input value={choice} onChange={(e) => setChoice(i, e.target.value)} placeholder={`Choice ${i + 1}`} maxLength={160} className={input} />
              {answered > 0 && (
                <span className="w-14 shrink-0 text-right text-xs text-faint tabular-nums" title={`${picks} picked this`}>
                  {picks} · {share(picks, answered)}%
                </span>
              )}
              {question.choices.length > 2 && (
                <Button variant="ghost" size="icon-sm" onClick={() => removeChoice(i)} aria-label={`Remove choice ${i + 1}`}>
                  <X className="size-3.5" />
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {question.choices.length < MAX_CHOICES && (
        <Button variant="ghost" size="sm" className="mt-1" onClick={() => onChange({ choices: [...question.choices, ''] })}>
          <Plus className="size-3.5" /> Add a choice
        </Button>
      )}
      <input
        value={question.why ?? ''}
        onChange={(e) => onChange({ why: e.target.value || undefined })}
        placeholder="Why it's right (shown after answering)"
        maxLength={300}
        className={cx(input, 'mt-2')}
      />
    </li>
  )
}
