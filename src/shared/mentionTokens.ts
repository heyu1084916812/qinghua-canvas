/**
 * `@[label](kind:id)` 引用令牌的纯文本解析、清理与序列映射工具。
 * 归属 `src/shared/` 以便 domain / features / workbenches / pages 跨层共享且零架构违规。
 */

export const MENTION_SPLIT_RE = /(@\[[^\]]*\]\((?:node|model|skill|preset|reference|kit):[^)]*\))/g

export type MentionKind = 'node' | 'model' | 'skill' | 'preset' | 'reference' | 'kit'

export interface MentionRef {
  kind: MentionKind
  /** 节点 id / 模型显示名（`(node:xxx)` 冒号后面那一段） */
  id: string
  /** chip 上显示的名字 */
  label: string
}

/**
 * 拼一条引用的存储形态。
 * 显示名里的 `[` `]` `(` `)` 会把存储形态切断，故替换为空格。
 */
export function mentionToken(kind: MentionKind, id: string, label: string): string {
  const safe = label.replace(/[[\]()]/g, ' ').replace(/\s+/g, ' ').trim() || id
  return `@[${safe}](${kind}:${id})`
}

/** 存储形态 → chip 上显示的名字 */
export function mentionLabel(token: string): string {
  return /^@\[([^\]]*)\]/.exec(token)?.[1] ?? token
}

/** 存储形态 → 引用类别（读不出来返回 null，不当引用处理） */
export function mentionKindOf(token: string): MentionKind | null {
  const m = /^@\[[^\]]*\]\((node|model|skill|preset|reference|kit):/.exec(token)
  return m?.[1] === 'node' ||
    m?.[1] === 'model' ||
    m?.[1] === 'skill' ||
    m?.[1] === 'preset' ||
    m?.[1] === 'reference' ||
    m?.[1] === 'kit'
    ? m[1]
    : null
}

/** 存储形态 → 它指向的标识（节点 id / 模型名 / 技能 id）；读不出来返回 null */
export function mentionIdOf(token: string): string | null {
  const m = /^@\[[^\]]*\]\((?:node|model|skill|preset|reference|kit):([^)]*)\)/.exec(token)
  return m?.[1]?.trim() || null
}

/** 把一段文本里所有引用解析出来（去重、保序）。 */
export function parseMentions(text: string): MentionRef[] {
  const out: MentionRef[] = []
  const seen = new Set<string>()
  for (const m of String(text ?? '').matchAll(
    /@\[([^\]]*)\]\((node|model|skill|preset|reference|kit):([^)]*)\)/g,
  )) {
    const kind = m[2] as MentionKind
    const id = (m[3] ?? '').trim()
    if (!id) continue
    const key = `${kind}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ kind, id, label: (m[1] ?? '').trim() || id })
  }
  return out
}

/** 发给对话 Agent 模型的消息正文里不留存储括号。 */
export function stripMentionMarkup(text: string): string {
  return String(text ?? '')
    .replace(/@\[([^\]]*)\]\((?:node|model|reference|kit):[^)]*\)/g, '@$1')
    .replace(/@\[([^\]]*)\]\(skill:[^)]*\)/g, '$1')
    .replace(/@\[([^\]]*)\]\(preset:[^)]*\)/g, '')
}

/** 按谓词原位改写 `@[label](kind:id)`（例如首页草稿 id → 画布真实节点 id）。 */
export function replaceMentionTargets(
  text: string,
  mapFn: (ref: MentionRef) => { id: string; label?: string } | null | undefined,
): string {
  return String(text ?? '').replace(
    /@\[([^\]]*)\]\((node|model|skill|preset|reference|kit):([^)]*)\)/g,
    (full, rawLabel: string, kind: MentionKind, rawId: string) => {
      const id = rawId.trim()
      const label = rawLabel.trim() || id
      const next = mapFn({ kind, id, label })
      if (!next) return full
      return mentionToken(kind, next.id, next.label ?? label)
    },
  )
}

/** 从正文里移除指定目标（如隐藏或删除某张首页上传图时自动清理对应 `@` 芯片）。 */
export function removeMentionTarget(
  text: string,
  targetId: string,
  kind: MentionKind = 'node',
): string {
  let out = ''
  for (const part of String(text ?? '').split(MENTION_SPLIT_RE)) {
    if (!part) continue
    if (
      part.startsWith('@[') &&
      mentionKindOf(part) === kind &&
      mentionIdOf(part) === targetId
    ) {
      continue
    }
    out += part
  }
  return out
    .replace(/[^\S\n]{2,}/g, ' ')
    .replace(/^[^\S\n]+|[^\S\n]+$/gm, '')
}

/**
 * 生图/生视频请求发给底层渠道前，按最终多模态图片数组顺序解析正文里的 `@` 引用：
 * - 若 `node:<id>` 在最终有序图片数组 `orderedImageIds` 中处于第 k 个（1-based），替换为 `图k`；
 * - 若不在最终图片数组中（被隐藏或文本节点等），替换为干净标题 `label`（不留 `@[...](node:...)`）。
 */
export function resolveMentionImageRefs(
  text: string,
  orderedImageIds: readonly string[],
): string {
  const rankMap = new Map<string, number>()
  orderedImageIds.forEach((id, idx) => {
    if (id && !rankMap.has(id)) rankMap.set(id, idx + 1)
  })
  return String(text ?? '')
    .replace(
      /@\[([^\]]*)\]\((node|model|skill|preset|reference|kit):([^)]*)\)/g,
      (_full, rawLabel: string, kind: MentionKind, rawId: string) => {
        const id = rawId.trim()
        const label = rawLabel.trim() || id
        if (kind === 'preset') return ''
        if (kind === 'node') {
          const k = rankMap.get(id)
          if (k !== undefined) return `图${k}`
          return label
        }
        return label
      },
    )
    .replace(/[^\S\n]{2,}/g, ' ')
    .trim()
}
