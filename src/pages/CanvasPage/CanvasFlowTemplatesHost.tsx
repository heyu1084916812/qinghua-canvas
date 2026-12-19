import { useCallback, useEffect, useState } from 'react'
import { subscribeFlowTemplateUiRequest } from '../../features/canvas/flowTemplates'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import { FlowTemplatesDock, type FlowTemplatesDockStore } from './FlowTemplatesDock'
import type { MyAssetsDockStore } from './myAssetsDockStore'
import { SaveFlowTemplateModal } from './SaveFlowTemplateModal'

export function CanvasFlowTemplatesHost({
  dock,
  myAssetsDock,
  projectId,
  store,
}: {
  dock: FlowTemplatesDockStore
  myAssetsDock: MyAssetsDockStore
  projectId: string
  store: CanvasStore
}) {
  const [saveOpen, setSaveOpen] = useState(false)

  const openSaveModal = useCallback(() => {
    if (store.getSelection().length === 0) {
      store.notify('请先在画布中选中要保存的节点')
      return
    }
    setSaveOpen(true)
  }, [store])

  useEffect(() => {
    return subscribeFlowTemplateUiRequest((req) => {
      if (req.kind === 'openSaveModal') {
        openSaveModal()
      } else if (req.kind === 'openDrawer') {
        dock.setOpen(true, { tab: req.tab, highlightId: req.highlightId })
        myAssetsDock.setOpen(false)
      }
    })
  }, [dock, myAssetsDock, openSaveModal])

  // 当「我的素材」抽屉打开时自动收起工作流抽屉，维持左侧单一挤占插槽互斥
  useEffect(() => {
    return myAssetsDock.subscribe(() => {
      if (myAssetsDock.getSnapshot()) dock.setOpen(false)
    })
  }, [dock, myAssetsDock])

  return (
    <>
      <FlowTemplatesDock
        dock={dock}
        otherDock={myAssetsDock}
        projectId={projectId}
        store={store}
        onOpenSaveModal={openSaveModal}
      />
      {saveOpen ? (
        <SaveFlowTemplateModal
          store={store}
          onClose={() => setSaveOpen(false)}
          onSaved={(savedId) => {
            setSaveOpen(false)
            dock.setOpen(true, { tab: 'mine', highlightId: savedId })
            myAssetsDock.setOpen(false)
          }}
        />
      ) : null}
    </>
  )
}
