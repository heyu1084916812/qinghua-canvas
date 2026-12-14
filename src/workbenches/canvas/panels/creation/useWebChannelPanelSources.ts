import { useEffect, useMemo, useState } from 'react'
import { usePlatformOptional } from '../../../../app/providers/PlatformProvider'
import { selectDefaultAccount } from '../../../../domain/shared/webChannelAccounts'
import { createWebChannelAccountStore, subscribeWebChannelAccounts } from '../../../../state/project/webChannelAccountStore'
import { createWebChannelStore, subscribeWebChannels } from '../../../../state/project/webChannelStore'
import type { WebChannelPanelSources } from './sourceMenuModel'

export interface WebChannelPanelSourcesState {
  sources: WebChannelPanelSources | null
  ready: boolean
}

export function useWebChannelPanelSourcesState(enabled: boolean): WebChannelPanelSourcesState {
  const platform = usePlatformOptional()
  const store = useMemo(() => platform && createWebChannelStore(platform.storage), [platform])
  const [sources, setSources] = useState<WebChannelPanelSources | null>(null)
  const [ready, setReady] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!enabled) return
    const refresh = () => setTick((v) => v + 1)
    const offSites = subscribeWebChannels(refresh)
    const offAccounts = subscribeWebChannelAccounts(refresh)
    return () => { offSites(); offAccounts() }
  }, [enabled])

  useEffect(() => {
    if (!enabled || !store || !platform) {
      setReady(true)
      return
    }
    let alive = true
    void Promise.all([store.load(), createWebChannelAccountStore(platform.storage).load()])
      .then(([sites, accounts]) => {
        if (!alive) return
        setSources({
          desktop: Boolean(platform.browserView || platform.agentBrowser),
          sites,
          unavailable: new Set(sites.filter((site) => !selectDefaultAccount(accounts, site.id)).map((site) => site.id)),
        })
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setReady(true)
      })
    return () => {
      alive = false
    }
  }, [enabled, store, tick, platform])

  if (!enabled || !platform) return { sources: null, ready: true }
  return { sources, ready }
}

export function useWebChannelPanelSources(enabled: boolean): WebChannelPanelSources | null {
  return useWebChannelPanelSourcesState(enabled).sources
}
