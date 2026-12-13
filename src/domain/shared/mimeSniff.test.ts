import { describe, expect, it } from 'vitest'
import { resolveMediaMime, sniffMimeFromBytes } from './mimeSniff'

describe('mimeSniff audio & media magic headers', () => {
  it('sniffs MP3 (ID3 tag and MPEG Layer-III frame sync)', () => {
    const id3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00])
    expect(sniffMimeFromBytes(id3)).toBe('audio/mpeg')
    expect(resolveMediaMime(id3, 'application/octet-stream')).toBe('audio/mpeg')

    const mp3Frame = new Uint8Array([0xff, 0xfb, 0x90, 0x64])
    expect(sniffMimeFromBytes(mp3Frame)).toBe('audio/mpeg')
  })

  it('sniffs WAV (RIFF....WAVE) without confusing WebP', () => {
    const wav = new Uint8Array(12)
    wav.set([0x52, 0x49, 0x46, 0x46], 0)
    wav.set([0x57, 0x41, 0x56, 0x45], 8)
    expect(sniffMimeFromBytes(wav)).toBe('audio/wav')

    const webp = new Uint8Array(12)
    webp.set([0x52, 0x49, 0x46, 0x46], 0)
    webp.set([0x57, 0x45, 0x42, 0x50], 8)
    expect(sniffMimeFromBytes(webp)).toBe('image/webp')
  })

  it('sniffs FLAC, OGG, and M4A/M4B MP4 audio brands', () => {
    expect(sniffMimeFromBytes(new TextEncoder().encode('fLaC\x00\x00\x00\x22'))).toBe('audio/flac')
    expect(sniffMimeFromBytes(new TextEncoder().encode('OggS\x00\x02'))).toBe('audio/ogg')

    const m4a = new Uint8Array(12)
    m4a.set(new TextEncoder().encode('ftypM4A '), 4)
    expect(sniffMimeFromBytes(m4a)).toBe('audio/mp4')

    const m4b = new Uint8Array(12)
    m4b.set(new TextEncoder().encode('ftypM4B '), 4)
    expect(sniffMimeFromBytes(m4b)).toBe('audio/mp4')

    const mp4 = new Uint8Array(12)
    mp4.set(new TextEncoder().encode('ftypisom'), 4)
    expect(sniffMimeFromBytes(mp4)).toBe('video/mp4')
  })
})
