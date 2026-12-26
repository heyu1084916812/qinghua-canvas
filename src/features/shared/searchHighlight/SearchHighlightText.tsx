import type { ReactNode } from 'react'
import styles from './SearchHighlightText.module.css'

export function SearchHighlightText({
  text,
  query,
}: {
  text: string
  query: string
}): ReactNode {
  const needle = query.trim()
  if (!needle) return text
  const lowerText = text.toLowerCase()
  const lowerNeedle = needle.toLowerCase()
  const parts: ReactNode[] = []
  let start = 0
  let hit = lowerText.indexOf(lowerNeedle, start)
  while (hit !== -1) {
    if (hit > start) parts.push(text.slice(start, hit))
    parts.push(
      <mark key={hit} className={styles.mark} data-search-highlight>
        {text.slice(hit, hit + needle.length)}
      </mark>,
    )
    start = hit + needle.length
    hit = lowerText.indexOf(lowerNeedle, start)
  }
  if (parts.length === 0) return text
  if (start < text.length) parts.push(text.slice(start))
  return <>{parts}</>
}
