import type { ReactNode } from 'react'
import styles from './SearchHighlightText.module.css'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function SearchHighlightText({
  text,
  query,
}: {
  text: string
  query: string
}): ReactNode {
  const tokens = [...new Set(query.trim().split(/\s+/).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  )
  if (tokens.length === 0) return text
  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi')
  const parts: ReactNode[] = []
  let lastIndex = 0
  let match = pattern.exec(text)
  while (match !== null) {
    const start = match.index
    const matched = match[0]
    if (start > lastIndex) parts.push(text.slice(lastIndex, start))
    parts.push(
      <mark key={start} className={styles.mark} data-search-highlight>
        {matched}
      </mark>,
    )
    lastIndex = start + matched.length
    if (matched.length === 0) pattern.lastIndex += 1
    match = pattern.exec(text)
  }
  if (parts.length === 0) return text
  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  return <>{parts}</>
}
