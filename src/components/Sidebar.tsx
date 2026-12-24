import { BookOpen, ChevronsUpDown, Cpu, Download, KeyRound, Library, LifeBuoy, LogOut, MoreHorizontal, PanelLeftClose, Plus, Sparkles, Trash2, Upload, UserCog, Users } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { LESSON_TOKENS, PLANS } from '../../shared/plans'
import type { AccountInfo, ModelTarget, ProjectSummary, ProviderInfo } from '../../shared/protocol'
import { useSupportEmail } from '../hooks/useSupportEmail'
import { UsageBar } from './BillingDialog'
import { Logo } from './Logo'
import { Button } from './ui/Button'
import { cx } from './ui/cx'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from './ui/Menu'

interface Props {
  account: AccountInfo
  onOpenBilling(): void
  onOpenTeam(): void
  /** Opens the workspace's AI models, to add a key. */
  onAddKey(): void
  onSwitchWorkspace(id: string): void
  onResendVerification(): void
  onSignOut(): void
  /** Opens the person's own account: their review, deleting the account. */
  onOpenAccount(): void
  summaries: ProjectSummary[]
  activeId: string | null
  providers: ProviderInfo[]
  target: ModelTarget
  onTarget(target: ModelTarget): void
  onHome(): void
  onOpen(id: string): void
  onExport(id: string): void
  onDelete(id: string): void
  onImport(file: File): void
  /** Collapses the inline sidebar or closes the drawer. */
  onCollapse(): void
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

export function timeAgo(iso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour')
  return relative.format(Math.round(hours / 24), 'day')
}

export function Sidebar({ account, onOpenAccount, onOpenBilling, onOpenTeam, onAddKey, onSwitchWorkspace, onResendVerification, onSignOut, summaries, activeId, providers, target, onTarget, onHome, onOpen, onExport, onDelete, onImport, onCollapse }: Props) {
  const importInput = useRef<HTMLInputElement>(null)

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-line bg-panel">
      <div className="flex h-14 shrink-0 items-center pr-2">
        <button onClick={onHome} className="flex h-full flex-1 cursor-pointer items-center gap-2.5 px-4 text-left">
          <Logo />
        </button>
        <Button variant="ghost" size="icon-sm" onClick={onCollapse} aria-label="Hide your lessons">
          <PanelLeftClose className="size-4" />
        </Button>
      </div>

      <div className="px-3">
        <Button variant="secondary" className="w-full" onClick={onHome}>
          <Plus className="size-4" /> New lesson
        </Button>
        <a
          href="/library"
          className="mt-1 flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-dim transition hover:bg-tint hover:text-ink"
        >
          <Library className="size-4" /> Lesson library
        </a>
      </div>

      <div className="mt-6 mb-1 flex items-center justify-between pr-2 pl-4">
        <span className="text-[11px] font-medium tracking-wide text-faint uppercase">Your lessons</span>
        <Button variant="ghost" size="icon-sm" title="Import a project file" onClick={() => importInput.current?.click()}>
          <Upload className="size-3.5" />
        </Button>
        <input
          ref={importInput}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onImport(file)
            e.target.value = ''
          }}
        />
      </div>

      <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {summaries.map((project) => (
          <div key={project.id} className="group relative">
            <button
              onClick={() => onOpen(project.id)}
              className={cx(
                'flex w-full cursor-pointer items-center gap-3 rounded-lg py-2 pr-9 pl-2.5 text-left transition',
                project.id === activeId ? 'bg-hover' : 'hover:bg-tint',
              )}
            >
              <BookOpen className={cx('size-4 shrink-0', project.id === activeId ? 'text-accent' : 'text-faint')} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{project.name}</span>
                <span className="block text-xs text-faint">
                  {project.outputCount} {project.outputCount === 1 ? 'chapter' : 'chapters'} · {timeAgo(project.updatedAt)}
                </span>
              </span>
            </button>
            <div className="absolute top-1.5 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              <Menu
                trigger={({ toggle }) => (
                  <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label={`Actions for ${project.name}`}>
                    <MoreHorizontal className="size-4" />
                  </Button>
                )}
              >
                <MenuItem icon={Download} onSelect={() => onExport(project.id)}>
                  Export as file
                </MenuItem>
                <MenuItem icon={Trash2} danger onSelect={() => confirm(`Delete “${project.name}”?`) && onDelete(project.id)}>
                  Delete
                </MenuItem>
              </Menu>
            </div>
          </div>
        ))}
        {summaries.length === 0 && <p className="px-3 py-2 text-[13px] text-faint">Your lessons will appear here.</p>}
      </nav>

      <AccountCard
        account={account}
        onOpenBilling={onOpenBilling}
        onOpenTeam={onOpenTeam}
        onSwitchWorkspace={onSwitchWorkspace}
        onOpenAccount={onOpenAccount}
        onResendVerification={onResendVerification}
        onSignOut={onSignOut}
      />
      <ModelPicker account={account} providers={providers} target={target} onTarget={onTarget} onAddKey={onAddKey} />
    </aside>
  )
}

/** Who pays for the next lesson with this model, in a line. */
function paidBy(provider: ProviderInfo | undefined, account: AccountInfo): string {
  if (!provider) return ''
  if (provider.source !== 'own') return 'Uses your plan\'s monthly lessons.'
  const { ownKeyAllowance, ownKeyTokensUsed } = account.billing
  if (ownKeyAllowance === null) return 'Paid on your key. Unlimited lessons on your plan.'
  return `Paid on your key. ${(ownKeyTokensUsed / LESSON_TOKENS).toFixed(1)} of ${ownKeyAllowance / LESSON_TOKENS} credits used this month.`
}

function ModelPicker({ account, providers, target, onTarget, onAddKey }: Pick<Props, 'account' | 'providers' | 'target' | 'onTarget' | 'onAddKey'>) {
  const provider = providers.find((p) => p.id === target.provider)
  const included = providers.filter((p) => p.source !== 'own')
  const own = providers.filter((p) => p.source === 'own')
  const canAddKey = account.billing.features.includes('ownProviders') && account.workspace.role === 'owner'

  return (
    <div className="m-3 rounded-xl border border-line bg-raised p-3">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-medium tracking-wide text-faint uppercase">
        <span
          className={cx('size-1.5 rounded-full', provider?.error ? 'bg-danger' : 'bg-emerald-600')}
          title={provider?.error ?? 'Connected'}
        />
        AI model
      </div>
      {/* Menus rather than <select>: at the foot of the screen a native list opens over its own box and
          hides the choices below the current one (macOS), so these open upwards. */}
      <Picker label="AI provider" value={provider?.label ?? 'Choose a model'}>
        <MenuLabel>Included in your plan</MenuLabel>
        {included.map((p) => (
          <MenuItem key={p.id} icon={Sparkles} checked={p.id === target.provider} onSelect={() => onTarget({ provider: p.id, model: '' })}>
            {p.label}
          </MenuItem>
        ))}
        {(own.length > 0 || canAddKey) && (
          <>
            <MenuSeparator />
            <MenuLabel>Your keys</MenuLabel>
            {own.map((p) => (
              <MenuItem key={p.id} icon={KeyRound} checked={p.id === target.provider} onSelect={() => onTarget({ provider: p.id, model: p.models[0] ?? '' })}>
                {p.label}
              </MenuItem>
            ))}
            {canAddKey && (
              <MenuItem icon={Plus} onSelect={onAddKey}>
                Add your own key…
              </MenuItem>
            )}
          </>
        )}
      </Picker>
      {provider && provider.source !== 'default' && (
        provider.models.length > 0 ? (
          <div className="mt-2">
            <Picker label="Model" value={target.model || 'Choose a model'}>
              {provider.models.map((model) => (
                <MenuItem key={model} icon={Cpu} checked={model === target.model} onSelect={() => onTarget({ ...target, model })}>
                  {model}
                </MenuItem>
              ))}
            </Picker>
          </div>
        ) : (
          // The provider could not list its models: let the person type one.
          <input
            value={target.model}
            placeholder="Model name"
            aria-label="Model"
            onChange={(e) => onTarget({ ...target, model: e.target.value })}
            className="mt-2 h-8 w-full rounded-lg border border-line bg-panel px-2 text-[13px] outline-none focus:border-accent/60"
          />
        )
      )}
      {provider?.error ? (
        <p className="mt-2 line-clamp-2 text-xs text-danger" title={provider.error}>
          {provider.error}
        </p>
      ) : (
        <p className="mt-2 text-xs text-faint">{paidBy(provider, account)}</p>
      )}
    </div>
  )
}

/** A choice that opens upwards, as a menu, from a box that looks like a select. */
function Picker({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <Menu
      side="top"
      align="start"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          className={cx(
            'flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg border bg-panel px-2 text-left text-[13px] outline-none focus-visible:border-accent/60',
            open ? 'border-accent/60' : 'border-line',
          )}
        >
          <span className="min-w-0 flex-1 truncate">{value}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-faint" />
        </button>
      )}
    >
      {children}
    </Menu>
  )
}

type CardProps = Pick<Props, 'account' | 'onOpenAccount' | 'onOpenBilling' | 'onOpenTeam' | 'onSwitchWorkspace' | 'onResendVerification' | 'onSignOut'>

function AccountCard({ account, onOpenAccount, onOpenBilling, onOpenTeam, onSwitchWorkspace, onResendVerification, onSignOut }: CardProps) {
  const { billing, workspaces, workspace } = account
  const plan = PLANS[billing.plan]
  const support = useSupportEmail()
  return (
    <div className="mx-3 mt-3 rounded-xl border border-line bg-raised p-3">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={account.name}>
          {account.name}
        </span>
        <Button variant="ghost" size="icon-sm" onClick={onOpenAccount} title="Account: your review, deleting the account">
          <UserCog className="size-3.5" />
        </Button>
        {support && (
          <a href={`mailto:${support}?subject=AI%20Theatre%20help`} title={`Help: write to ${support}`} aria-label="Help">
            <Button variant="ghost" size="icon-sm" tabIndex={-1}>
              <LifeBuoy className="size-3.5" />
            </Button>
          </a>
        )}
        <Button variant="ghost" size="icon-sm" onClick={onSignOut} title="Sign out">
          <LogOut className="size-3.5" />
        </Button>
      </div>
      {!account.emailVerified && (
        <p className="mt-1 text-xs text-dim">
          Email not confirmed.{' '}
          <button onClick={onResendVerification} className="cursor-pointer font-medium text-accent hover:underline">
            Send the link again
          </button>
        </p>
      )}
      {workspaces.length > 1 && (
        <select
          value={workspace.id}
          onChange={(e) => onSwitchWorkspace(e.target.value)}
          aria-label="Workspace"
          className="mt-2 h-8 w-full cursor-pointer rounded-lg border border-line bg-panel px-2 text-[13px] outline-none focus:border-ink/40"
        >
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {w.role === 'owner' ? '' : ' (team)'}
            </option>
          ))}
        </select>
      )}
      <UsageBar used={billing.tokensUsed / LESSON_TOKENS} allowance={billing.tokenAllowance / LESSON_TOKENS} extra={billing.extraTokens / LESSON_TOKENS} className="mt-2" />
      <div className="mt-3 flex gap-2">
        <Button variant={billing.plan === 'free' ? 'primary' : 'secondary'} size="sm" className="flex-1 justify-center" onClick={onOpenBilling}>
          {billing.plan === 'free' ? 'Upgrade' : `${plan.name} plan`}
        </Button>
        <Button variant="secondary" size="sm" onClick={onOpenTeam} title="AI models, brand and your account">
          <Users className="size-3.5" /> Workspace
        </Button>
      </div>
    </div>
  )
}
