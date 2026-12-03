import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { useLightboxSources } from './lightboxFlipController'

const readAsset = vi.hoisted(() => vi.fn((_hash?: string, _options?: unknown) => ({ url: null, mime: null })))
vi.mock('./galleryCrossfade', () => ({ useLightboxAssetMeta: readAsset }))

function Viewer({ entering, src, pixelMode = false }: { entering: boolean; src?: string; pixelMode?: boolean }) {
  const { primary } = useLightboxSources('dog', pixelMode, { assetHash: 'dog', kind: 'image', src }, entering)
  return createElement('img', { src: primary ?? undefined })
}

describe('lightbox image reads during entry', () => {
  it('uses the displayed thumbnail until entry completes, including on reopening the same asset', () => {
    for (const entering of [true, false, true, false]) {
      readAsset.mockClear()
      expect(renderToStaticMarkup(createElement(Viewer, { entering, src: 'thumb.jpg' }))).toContain('thumb.jpg')
      expect(readAsset.mock.calls.some(([hash]) => hash === 'dog')).toBe(!entering)
    }
  })

  it('loads immediately without a node image and in editing modes', () => {
    for (const props of [{}, { src: 'thumb.jpg', pixelMode: true }]) {
      readAsset.mockClear()
      renderToStaticMarkup(createElement(Viewer, { entering: true, ...props }))
      expect(readAsset.mock.calls.some(([hash]) => hash === 'dog')).toBe(true)
    }
  })
})
