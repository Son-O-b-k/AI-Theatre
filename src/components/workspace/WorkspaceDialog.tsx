import { useState } from 'react'
import { PLANS, type Feature } from '../../../shared/plans'
import type { AccountInfo } from '../../../shared/protocol'
import { Button } from '../ui/Button'
import { cx } from '../ui/cx'
import { Dialog } from '../ui/Dialog'
import { AccountTab } from './AccountTab'
import { BrandTab } from './BrandTab'
import { ProvidersTab } from './ProvidersTab'
import { SsoTab } from './SsoTab'
import { TeamTab } from './TeamTab'

export type WorkspaceTab = 'team' | 'brand' | 'models' | 'sso' | 'account'
type Tab = WorkspaceTab

// The Pi app has no Team or Single sign-on tabs: both work by email, which Pi accounts don't have,
// and Teams is not sold in Pi.
const TABS: { id: Tab; label: string; feature?: Feature }[] = [
  { id: 'models', label: 'AI models', feature: 'ownProviders' },
  { id: 'brand', label: 'Brand', feature: 'branding' },
  { id: 'account', label: 'Account' },
]

interface Props {
  account: AccountInfo
  /** The tab to open on; AI models when not given (or when that tab is hidden). */
  initialTab?: Tab
  onChanged(): void
  /** The model list changed (a provider was added or removed). */
  onProvidersChanged(): void
  onSeePlans(): void
  onClose(): void
}

/** Workspace settings, one tab per area; tabs the plan does not include offer the plans instead. */
export function WorkspaceDialog({ account, initialTab = 'models', onChanged, onProvidersChanged, onSeePlans, onClose }: Props) {
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === initialTab) ? initialTab : TABS[0].id)
  const isOwner = account.workspace.role === 'owner'
  const current = TABS.find((t) => t.id === tab)!
  const locked = current.feature && !account.billing.features.includes(current.feature)
  const plan = current.feature && Object.values(PLANS).find((p) => p.allows.includes(current.feature!))

  return (
    <Dialog title="Workspace" onClose={onClose} wide>
      <div className="mb-5 flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cx(
              '-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm transition',
              t.id === tab ? 'border-ink font-medium text-ink' : 'border-transparent text-dim hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {locked ? (
        <div>
          <p className="text-sm text-dim">This is part of the {plan?.name} plan.</p>
          <Button variant="primary" size="sm" className="mt-4" onClick={onSeePlans}>
            See plans
          </Button>
        </div>
      ) : tab === 'team' ? (
        <TeamTab isOwner={isOwner} />
      ) : tab === 'brand' ? (
        <BrandTab isOwner={isOwner} onChanged={onChanged} />
      ) : tab === 'account' ? (
        <AccountTab account={account} />
      ) : tab === 'models' ? (
        <ProvidersTab isOwner={isOwner} plan={account.billing.plan} onChanged={onProvidersChanged} />
      ) : (
        <SsoTab isOwner={isOwner} />
      )}
    </Dialog>
  )
}
