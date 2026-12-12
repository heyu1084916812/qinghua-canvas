import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import {
  deactivateAgentHost,
  getAgentHost,
  subscribeAgentHosts,
  invalidateAgentHostsForHmr,
  registerAgentHostRenderer,
  setAgentHostDisposer,
  setAgentHostOpen,
  upsertAgentHost,
  type AgentHostRendererProps,
} from '../../../../app/AgentHostRegistry'
import {
  disposeAllProjectRuntimes,
  registerProjectRuntime,
} from '../../../../app/ProjectRuntimeRegistry'
import {
  hasPendingPromptAgentHandoff,
  subscribeAgentHandoff,
  subscribePromptAgentHandoff,
  subscribeReferenceAgentHandoff,
  subscribeWebPageAgentHandoff,
} from '../../../../features/canvas/agentHandoff'
import {
  type TaskShutdownControl,
} from '../../../../features/shared/lifecycle/taskLifecycle'
import type { CanvasStore } from '../../../../state/workbenches/canvas/store'
import {
  CanvasExecutionValueProvider,
  createCanvasExecutionHostAdapter,
  useCanvasExecution,
  type CanvasExecutionApi,
} from '../../execution/CanvasExecutionProvider'
import {
  isCanvasExecutionRuntimeClosed,
} from '../../execution/canvasExecutionRuntime'
import {
  CanvasStoreProvider,
  useCanvasStore,
} from '../../storeContext'
import { AgentDock } from './AgentDock'
import styles from './AgentDock.module.css'
import { createCanvasAgentHostShutdownControl } from './canvasAgentHostShutdown'

export const CANVAS_AGENT_HOST_KIND = 'canvas-agent'

export interface CanvasAgentHostPayload {
  projectId: string
  store: CanvasStore
  execution: CanvasExecutionApi
}

export function canvasAgentHostId(projectId: string): string {
  return `${CANVAS_AGENT_HOST_KIND}:${projectId}`
}

function isCanvasAgentHostPayload(
  payload: unknown,
): payload is CanvasAgentHostPayload {
  if (!payload || typeof payload !== 'object') return false
  const row = payload as Partial<CanvasAgentHostPayload>
  return (
    typeof row.projectId === 'string' &&
    typeof row.store === 'object' &&
    row.store !== null &&
    typeof row.execution === 'object' &&
    row.execution !== null
  )
}

export function CanvasAgentHostRenderer({
  host,
}: AgentHostRendererProps) {
  const registerDispose = useCallback(
    (beginShutdown: () => TaskShutdownControl) =>
      setAgentHostDisposer(host.id, beginShutdown, host.generation),
    [host.generation, host.id],
  )
  const payload = host.payload
  if (!isCanvasAgentHostPayload(payload)) return null
  return (
    <CanvasStoreProvider store={payload.store}>
      <CanvasExecutionValueProvider value={payload.execution}>
        <div
          data-canvas-agent-host={payload.projectId}
          style={{ display: 'contents' }}
        >
          <AgentDock
            hostId={host.id}
            projectId={payload.projectId}
            active={host.active}
            open={host.open}
            onOpenChange={(open) =>
              setAgentHostOpen(host.id, open)}
            onDisposeReady={registerDispose}
          />
        </div>
      </CanvasExecutionValueProvider>
    </CanvasStoreProvider>
  )
}

function ensureCanvasAgentHostRenderer(): void {
  registerAgentHostRenderer(
    CANVAS_AGENT_HOST_KIND,
    CanvasAgentHostRenderer,
  )
}

ensureCanvasAgentHostRenderer()

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    invalidateAgentHostsForHmr(CANVAS_AGENT_HOST_KIND)
    void disposeAllProjectRuntimes().catch((error) => {
      console.error('[agent-host] HMR dispose failed', error)
    })
  })
}

/**
 * CanvasPage 内的薄 bridge：只发布 store + execution 的常驻 descriptor。
 *
 * 路由卸载时只把 host 标成 inactive；renderer、AgentPanel 与运行态继续留在
 * AppShell 的 AgentHostOutlet 中。
 */
export function CanvasAgentHostBridge({
  projectId,
}: {
  projectId: string
}) {
  const store = useCanvasStore()
  const execution = useCanvasExecution()
  const executionHost = useMemo(
    () => createCanvasExecutionHostAdapter(projectId, execution),
    [execution, projectId],
  )
  const payload = useMemo<CanvasAgentHostPayload>(
    () => ({ projectId, store, execution: executionHost }),
    [executionHost, projectId, store],
  )
  const payloadRef = useRef(payload)
  payloadRef.current = payload
  const hostId = canvasAgentHostId(projectId)

  useLayoutEffect(() => {
    ensureCanvasAgentHostRenderer()
    if (isCanvasExecutionRuntimeClosed(projectId)) return
    const host = upsertAgentHost({
      id: hostId,
      kind: CANVAS_AGENT_HOST_KIND,
      payload,
      active: true,
    })
    registerProjectRuntime({
      projectId,
      key: CANVAS_AGENT_HOST_KIND,
      beginDispose: () =>
        createCanvasAgentHostShutdownControl({
          projectId,
          hostId,
          generation: host.generation,
        }),
    })
  }, [hostId, payload, projectId])

  useLayoutEffect(
    () => () => deactivateAgentHost(hostId, payloadRef.current),
    [hostId],
  )

  useEffect(
    () =>
      subscribeAgentHandoff(projectId, () => {
        setAgentHostOpen(hostId, true)
      }),
    [hostId, projectId],
  )

  useEffect(
    () =>
      subscribeReferenceAgentHandoff(projectId, () => {
        setAgentHostOpen(hostId, true)
      }),
    [hostId, projectId],
  )

  /** 画布浏览器「交给 Agent」（#1089）：同样把对话窗打开 */
  useEffect(
    () =>
      subscribeWebPageAgentHandoff(projectId, () => {
        setAgentHostOpen(hostId, true)
      }),
    [hostId, projectId],
  )

  /** 首页发起创作交接（#1304）：挂载时如有 pending 立即打开，后续订阅实时打开 */
  useEffect(() => {
    if (hasPendingPromptAgentHandoff(projectId)) {
      setAgentHostOpen(hostId, true)
    }
    return subscribePromptAgentHandoff(projectId, () => {
      setAgentHostOpen(hostId, true)
    })
  }, [hostId, projectId])

  const open = useSyncExternalStore(subscribeAgentHosts, () => getAgentHost(hostId)?.open ?? false)
  const bounce = useRef<Animation | null>(null)
  return (
    <button
      type="button"
      className={styles.orb}
      data-canvas-agent
      data-agent-orb
      data-agent-expanded={open}
      aria-expanded={open}
      aria-controls={`canvas-agent-panel-${projectId.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
      aria-label={open ? '收起 Agent' : '打开 Agent'}
      onClick={(event) => {
        bounce.current?.cancel()
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          bounce.current = event.currentTarget.animate([
            { transform: 'scale(1)' },
            { transform: 'translateY(1px) scale(.94)', offset: .2 },
            { transform: 'translateY(-5px) scale(1.025)', offset: .55 },
            { transform: 'scale(1)' },
          ], { duration: 280, easing: 'ease-out' })
        }
        setAgentHostOpen(hostId, !open)
      }}
    >
      <span className={styles.orbSwirl} aria-hidden="true" />
      <span className={styles.orbGlint} aria-hidden="true" />
      <span className={styles.orbLabel} aria-hidden="true">{open ? '收起 Agent' : 'Agent'}</span>
    </button>
  )
}
