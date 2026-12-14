import { useEffect, useMemo, useRef, useState } from 'react'
import { extractFlowTemplateFromSelection } from '../../domain/canvas/flowTemplates/extractFlowTemplate'
import {
  FLOW_TEMPLATE_CATEGORIES,
  summarizeFlowTemplateNodePrompt,
} from '../../domain/canvas/flowTemplates/types'
import { useFlowTemplates } from '../../features/canvas/flowTemplates'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import { Icon, Package } from '../../ui/icon'
import styles from './SaveFlowTemplateModal.module.css'

export function SaveFlowTemplateModal({
  store,
  onClose,
  onSaved,
}: {
  store: CanvasStore
  onClose: () => void
  onSaved: (savedId: string) => void
}) {
  const { saveTemplate } = useFlowTemplates()
  const graph = store.getSnapshot()
  const selection = store.getSelection()

  const extracted = useMemo(
    () => extractFlowTemplateFromSelection(graph, selection),
    [graph, selection],
  )

  const defaultName = useMemo(() => {
    const firstTitle = extracted.nodes[0]?.title?.trim() || '画布工作流'
    return extracted.nodes.length > 1 ? `${firstTitle} 等 ${extracted.nodes.length} 节点` : firstTitle
  }, [extracted.nodes])

  const defaultDesc = useMemo(() => {
    const prompts = extracted.nodes
      .map((n) => summarizeFlowTemplateNodePrompt(n))
      .filter(Boolean)
    if (prompts.length > 0) return prompts.slice(0, 2).join('；').slice(0, 120)
    return '由画布多选节点保存的无素材工作流模板，可直接实例化复用提示词与模型参数。'
  }, [extracted.nodes])

  const [name, setName] = useState(defaultName)
  const [category, setCategory] = useState<string>(FLOW_TEMPLATE_CATEGORIES[0])
  const [desc, setDesc] = useState(defaultDesc)
  const [pinned, setPinned] = useState(true)
  const [saving, setSaving] = useState(false)
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    nameRef.current?.focus()
    nameRef.current?.select()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const submit = async () => {
    if (saving || extracted.nodes.length === 0) return
    setSaving(true)
    try {
      const saved = await saveTemplate({
        name: name.trim() || defaultName,
        category,
        desc: desc.trim() || defaultDesc,
        pinned,
        nodes: extracted.nodes,
        edges: extracted.edges,
      })
      store.showUndoBar(
        `已保存「${saved.name}」到我的工作流（已自动剥离 ${extracted.strippedAssetCount} 份素材）`,
      )
      onSaved(saved.id)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={styles.scrim}
      data-save-flow-modal
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="save-wf-title">
        <div className={styles.head}>
          <div className={styles.title} id="save-wf-title">
            <Icon icon={Package} px={16} />
            <span>保存为工作流模板</span>
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose}>
            取消
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.stripBox} data-save-wf-summary>
            <div className={styles.stripRow}>
              <span className={styles.pillKeep}>已保留</span>
              <span>
                <strong>
                  已保留 {extracted.nodes.length} 节点 · {extracted.edges.length} 连线
                </strong>
                （相对布局、全部提示词、技能绑定与模型 / 比例 / 分辨率 / 数量参数
                {extracted.droppedExternalEdgeCount > 0
                  ? `，已剔除 ${extracted.droppedExternalEdgeCount} 条选区外连线`
                  : ''}
                ）
              </span>
            </div>
            <div className={styles.stripRow}>
              <span className={styles.pillDrop}>已剥离</span>
              <span>
                <strong>已剥离 {extracted.strippedAssetCount} 份素材</strong>
                （原图与历史成品引用已全部清空，放入画布时以空槽等待新图，零串图污染）
              </span>
            </div>
          </div>

          <div className={styles.fieldRow}>
            <div className={styles.field}>
              <label htmlFor="save-wf-name">工作流名称</label>
              <input
                ref={nameRef}
                id="save-wf-name"
                type="text"
                data-save-wf-name
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="输入便于检索的名称"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="save-wf-category">分类</label>
              <select
                id="save-wf-category"
                data-save-wf-category
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {FLOW_TEMPLATE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={styles.field}>
            <label htmlFor="save-wf-desc">说明（便于检索与理解复用）</label>
            <textarea
              id="save-wf-desc"
              rows={2}
              data-save-wf-desc
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="例如：上传商品原图后一键出策划文案与 3:4 精修图"
            />
          </div>
        </div>

        <div className={styles.foot}>
          <label className={styles.checkPin}>
            <input
              type="checkbox"
              data-save-wf-pin
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
            />
            同时置顶到右键「调用工作流」快捷菜单
          </label>
          <div className={styles.btns}>
            <button type="button" className={styles.btnGhost} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className={styles.btnPrimary}
              data-save-wf-submit
              disabled={saving || extracted.nodes.length === 0}
              onClick={() => void submit()}
            >
              保存到我的工作流
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
