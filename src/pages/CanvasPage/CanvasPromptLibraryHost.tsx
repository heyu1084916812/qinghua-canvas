import { lazy, Suspense, useEffect, useState } from 'react'
import {
  subscribePromptLibraryModal,
  type PromptLibraryModalRequest,
} from '../../features/canvas/promptLibraryHandoff'

const PromptLibraryModal = lazy(() =>
  import('../../workbenches/canvas/panels/PromptLibraryModal').then((module) => ({
    default: module.PromptLibraryModal,
  })),
)

/** 画布级词库管理弹窗宿主：接住创作面板与 Ctrl+K 的打开请求。 */
export function CanvasPromptLibraryHost({ projectId }: { projectId: string }) {
  const [request, setRequest] = useState<PromptLibraryModalRequest | null>(null)

  useEffect(
    () =>
      subscribePromptLibraryModal(projectId, (next) => {
        setRequest(next)
      }),
    [projectId],
  )

  useEffect(() => {
    setRequest(null)
  }, [projectId])

  if (!request) return null

  return (
    <Suspense fallback={null}>
      <PromptLibraryModal
        initialMode={request.mode ?? 'browse'}
        initialScope={request.scope ?? 'generation'}
        prefillContent={request.prefillContent ?? ''}
        onInject={request.onInject}
        onClose={() => setRequest(null)}
      />
    </Suspense>
  )
}
