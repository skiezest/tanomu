import { accountsOf, activeAccount, type ClaudeAccount } from '@shared/accounts'
import { accountLimits, usageSummary, type ProviderLimits } from '@shared/limits'
import { useScop } from '@/state/store'
import { useNow } from '@/features/board/time'
import { useLimits } from './limitsStore'

export interface AccountUsage {
  account: ClaudeAccount
  /** The one new work (and the Delegate) runs on. */
  active: boolean
  limits?: ProviderLimits
  summary: ReturnType<typeof usageSummary>
}

/** Every Claude account with its plan usage, Main first, as main last read it. */
export function useAccountUsage(): AccountUsage[] {
  const accounts = useScop((s) => s.settings.accounts)
  const activeId = useScop((s) => s.settings.activeAccountId)
  const limits = useLimits((s) => s.limits)
  const now = useNow(30_000)
  const settings = { accounts, activeAccountId: activeId }
  const active = activeAccount(settings).id
  return accountsOf(settings).map((account) => {
    const own = accountLimits(limits, account.id, active)
    return { account, active: account.id === active, limits: own, summary: usageSummary(own, now) }
  })
}
