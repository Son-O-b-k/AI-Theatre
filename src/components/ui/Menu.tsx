import { Check, ChevronDown, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useMediaQuery } from '../../hooks/useLayout'
import { cx } from './cx'

interface MenuProps {
  trigger(props: { open: boolean; toggle(): void }): ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
}

/**
 * A dropdown that closes on outside click, Escape, or choosing an item. On a phone it opens as a sheet
 * along the bottom of the screen. When it holds more than fits, a fade with "More" marks the bottom
 * edge until it is scrolled to the end: phones show no scrollbar to say so.
 */
export function Menu({ trigger, children, align = 'end', side = 'bottom' }: MenuProps) {
  const [open, setOpen] = useState(false)
  const [more, setMore] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const phone = useMediaQuery('(max-width: 639px)')

  const measure = () => {
    const el = list.current
    setMore(!!el && el.scrollHeight - el.scrollTop - el.clientHeight > 4)
  }
  useLayoutEffect(() => {
    if (open) measure()
  }, [open, phone])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      {trigger({ open, toggle: () => setOpen((value) => !value) })}
      {open && phone && <div aria-hidden className="fixed inset-0 z-30 bg-ink/30" onPointerDown={() => setOpen(false)} />}
      {open && (
        <div
          className={cx(
            'z-30 overflow-hidden border border-line-strong bg-raised shadow-xl shadow-ink/10',
            phone
              ? 'fixed inset-x-2 bottom-2 rounded-2xl'
              : cx('absolute w-max min-w-64 rounded-xl', align === 'end' ? 'right-0' : 'left-0', side === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2'),
          )}
        >
          <div
            ref={list}
            role="menu"
            onClick={() => setOpen(false)}
            onScroll={measure}
            className={cx('overflow-y-auto overscroll-contain p-1.5', phone ? 'max-h-[75dvh] pb-3' : 'max-h-[70vh]')}
          >
            {phone && <div aria-hidden className="mx-auto mt-1 mb-2 h-1 w-10 rounded-full bg-line-strong" />}
            {children}
          </div>
          {more && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 flex h-12 items-end justify-center bg-gradient-to-t from-raised via-raised/90 to-transparent pb-1.5 text-[11px] font-medium text-faint"
            >
              <span className="flex items-center gap-1">
                More <ChevronDown className="size-3.5" />
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface ItemProps {
  icon: LucideIcon
  children: ReactNode
  hint?: string
  danger?: boolean
  disabled?: boolean
  /** Makes this one of a set of choices, marked when chosen. */
  checked?: boolean
  onSelect(): void
}

export function MenuItem({ icon: Icon, children, hint, danger, disabled, checked, onSelect }: ItemProps) {
  return (
    <button
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
      className={cx(
        'flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] transition',
        'hover:bg-tint disabled:pointer-events-none disabled:opacity-40',
        danger ? 'text-danger' : 'text-ink',
      )}
    >
      <Icon className="size-4 shrink-0 opacity-75" />
      <span className="flex-1 whitespace-nowrap">{children}</span>
      {hint && <span className="ml-4 max-w-40 truncate text-xs text-faint">{hint}</span>}
      {checked !== undefined && <Check className={cx('size-4 shrink-0 text-accent', !checked && 'invisible')} />}
    </button>
  )
}

export const MenuSeparator = () => <div className="my-1.5 h-px bg-line" />

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">{children}</div>
)
