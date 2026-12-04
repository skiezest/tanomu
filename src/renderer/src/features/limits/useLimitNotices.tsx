import { useEffect } from 'react'
import { Button, toast } from '@/ds'
import { AlertTriangle } from '@/ds/icons'
import { leftPercent, levelOf, lowNotice, lowNoticeKey, shownProviders, tightest, type LimitLevel } from '@shared/limits'
import { hasSeveralAccounts } from '@shared/accounts'
import { useScop } from '@/state/store'
import { setLimitsOpen, startLimits, useLimits } from './limitsStore'

const SHOW_FOR_MS = 10_000

/** Notices already shown this session: once per window, per level, per reset. */
const noticed = new Set<string>()

/**
 * Starts following the plan limits, and says so once when a provider's tightest window runs low (20% left) and again
 * when it's almost out (5%), before an agent stops on it. A window that resets can warn again next time. Off while no
 * agents run (`enabled` false): nothing is read and nothing is said.
 */
export function useLimitNotices(enabled = true): void {
  useEffect(() => {
    if (!enabled) return
    startLimits()
    const check = () => {
      const now = Date.now()
      for (const p of shownProviders(useLimits.getState().limits)) {
        if (p.state !== 'ok') continue
        const window = tightest(p, now)
        if (!window) continue
        const level: LimitLevel = p.limited ? 'critical' : levelOf(leftPercent(window, now))
        if (level === 'ok') continue
        const key = lowNoticeKey(p.provider, window, level)
        if (noticed.has(key)) continue
        noticed.add(key)
        // Reaching critical also covers low: no second, milder notice afterwards.
        if (level === 'critical') noticed.add(lowNoticeKey(p.provider, window, 'low'))
        const { title, body } = lowNotice(p.provider, window, now, p.limited)
        toast(
          {
            title,
            body,
            icon: <AlertTriangle />,
            action: (
              <Button size="sm" onClick={() => setLimitsOpen(true)}>
                {/* With several Claude accounts the dropdown is where another is picked: Scop never switches by itself. */}
                {p.provider === 'claude' && hasSeveralAccounts(useScop.getState().settings) ? 'Switch account…' : 'Details'}
              </Button>
            ),
          },
          SHOW_FOR_MS,
        )
      }
    }
    check()
    return useLimits.subscribe((s, before) => s.limits !== before.limits && check())
  }, [enabled])
}
