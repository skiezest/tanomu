import { useEffect } from 'react'
import { shouldOfferCleanup, spaceNotice } from '@shared/cleanup'
import { Button, dismissToast, toast } from '@/ds'
import { AlertTriangle } from '@/ds/icons'
import { bridge } from '@/bridge'
import { lastSpaceNotice, openCleanup, rememberSpaceNotice, useCleanup } from './store'

const SHOW_FOR_MS = 12_000

/**
 * Offers the clean-up when main says space runs low (every few minutes, and at once when an agent
 * fails on a full disk): the first time, again when it turns critical, and otherwise at most daily.
 */
export function useDiskNotices(): void {
  useEffect(
    () =>
      bridge.disk.onLow((report) => {
        const now = Date.now()
        if (report.level === 'ok' || useCleanup.getState().open || !shouldOfferCleanup(report.level, lastSpaceNotice(), now)) return
        rememberSpaceNotice({ level: report.level, at: now })
        const { title, body } = spaceNotice(report)
        const id = toast(
          {
            title,
            body,
            icon: <AlertTriangle />,
            action: (
              <Button
                size="sm"
                onClick={() => {
                  dismissToast(id)
                  openCleanup()
                }}
              >
                Clean up…
              </Button>
            ),
          },
          SHOW_FOR_MS,
        )
      }),
    [],
  )
}
