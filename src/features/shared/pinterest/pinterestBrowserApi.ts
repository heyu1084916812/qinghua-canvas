import type { PinterestBoard } from '../../../domain/inspiration/pinterest'

export interface PinterestResourceOverview {
  ok: boolean
  loggedIn: boolean
  username: string
  boards: PinterestBoard[]
  sections: PinterestBoard[]
}

/**
 * 在已登录 Pinterest 同源隐藏窗口中通过 `agent_browser_run_async` 拉取全部收藏板与分层。
 * 遵循 `agent_browser.rs` 约定：结果必须以 `JSON.stringify(...)` 写入 `window.__qhWebAsync`。
 */
export const PINTEREST_RESOURCE_BOARDS_SCRIPT = `(async () => {
  const done = (payload) => { window.__qhWebAsync = JSON.stringify(payload); };
  try {
    const path = location.pathname || '/';
    const loginWall = path.startsWith('/login')
      || Boolean(document.querySelector('input[type="password"], [data-test-id="simple-login-button"]'));
    if (loginWall) return done({ ok: true, loggedIn: false, username: '', boards: [], sections: [] });
    const reserved = ['me', 'search', 'ideas', 'today', 'settings', 'business', 'login', 'logout', 'oauth', 'pin', 'explore'];
    const detectUser = () => {
      const m1 = path.match(/^\\/([^/]+)\\/_(?:boards|pins|saved|created|profile)\\/?/i);
      if (m1 && m1[1] && m1[1].toLowerCase() !== 'me') return m1[1];
      const links = document.querySelectorAll('a[data-test-id="header-profile"], a[href$="/_saved/"], a[href$="/_boards/"], a[href$="/_pins/"]');
      for (const a of links) {
        try {
          const p = new URL(a.getAttribute('href') || '', location.origin).pathname;
          const m = p.match(/^\\/([^/]+)\\/(?:_(?:saved|boards|pins)\\/?)?$/i);
          if (m && m[1] && !reserved.includes(m[1].toLowerCase())) return m[1];
        } catch {}
      }
      return '';
    };
    const normBoardPath = (url) => {
      if (!url || typeof url !== 'string') return '';
      try {
        const p = new URL(url, location.origin).pathname.replace(/\\/+$/, '') + '/';
        return /^\\/[^/]+\\/[^/]+\\/$/.test(p) ? p : '';
      } catch { return ''; }
    };
    const reqHeaders = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' };
    const fetchResource = async (endpoint, options) => {
      const qs = new URLSearchParams({ source_url: path, data: JSON.stringify({ options, context: {} }) });
      const res = await fetch(endpoint + '?' + qs.toString(), { credentials: 'include', headers: reqHeaders });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    };
    let username = detectUser();
    const rawBoards = [];
    const seen = new Set();
    let bookmark = null;
    for (let page = 0; page < 5; page++) {
      const opts = {
        page_size: 100,
        field_set_key: 'detailed',
        include_archived: false,
        privacy_filter: 'all',
        sort: 'last_pinned_to',
        ...(username ? { username } : {}),
        ...(bookmark ? { bookmarks: [bookmark] } : {}),
      };
      const json = await fetchResource('/resource/BoardsResource/get/', opts);
      const rows = json && json.resource_response && Array.isArray(json.resource_response.data)
        ? json.resource_response.data
        : [];
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const id = normBoardPath(row.url);
        const name = String(row.name || '').trim();
        if (!id || !name || seen.has(id.toLowerCase())) continue;
        if (!username && row.owner && typeof row.owner.username === 'string') username = row.owner.username;
        seen.add(id.toLowerCase());
        const pinCount = typeof row.pin_count === 'number' && Number.isFinite(row.pin_count) ? row.pin_count : undefined;
        rawBoards.push({ id, numericId: row.id ? String(row.id) : '', name, ...(pinCount !== undefined ? { pinCount } : {}) });
      }
      const nextBm = json && json.resource_response ? json.resource_response.bookmark : null;
      if (!nextBm || nextBm === '-end-' || nextBm === bookmark || rows.length === 0) break;
      bookmark = String(nextBm);
    }
    const sections = [];
    const seenSec = new Set();
    for (const board of rawBoards.slice(0, 20)) {
      if (!board.numericId) continue;
      try {
        const sJson = await fetchResource('/resource/BoardSectionsResource/get/', { board_id: board.numericId, page_size: 100 });
        const sRows = sJson && sJson.resource_response && Array.isArray(sJson.resource_response.data)
          ? sJson.resource_response.data
          : [];
        for (const sr of sRows) {
          if (!sr || typeof sr !== 'object') continue;
          const slug = String(sr.slug || '').trim();
          const secName = String(sr.title || slug).trim();
          if (!slug || !secName) continue;
          const secId = board.id + slug + '/';
          if (seenSec.has(secId.toLowerCase())) continue;
          seenSec.add(secId.toLowerCase());
          const pinCount = typeof sr.pin_count === 'number' && Number.isFinite(sr.pin_count) ? sr.pin_count : undefined;
          sections.push({
            id: secId,
            name: '↳ ' + board.name + ' / ' + secName,
            kind: 'section',
            parentBoardId: board.id,
            ...(pinCount !== undefined ? { pinCount } : {}),
          });
        }
      } catch {}
    }
    done({
      ok: true,
      loggedIn: true,
      username,
      boards: rawBoards.map(({ numericId: _n, ...rest }) => rest),
      sections,
    });
  } catch (err) {
    done({ ok: false, loggedIn: true, username: '', boards: [], sections: [], error: String(err) });
  }
})()`

function normalizeBoardKey(id: string): string {
  const clean = id.trim().replace(/\/+$/, '')
  return (clean.startsWith('/') ? clean : `/${clean}`).toLowerCase() + '/'
}

function normalizeBoardId(id: string): string {
  const clean = id.trim().replace(/\/+$/, '')
  return (clean.startsWith('/') ? clean : `/${clean}`) + '/'
}

export function parsePinterestResourceOverview(raw: string): PinterestResourceOverview {
  const data = JSON.parse(raw) as Record<string, unknown>
  const ok = Boolean(data.ok)
  const loggedIn = Boolean(data.loggedIn)
  const username = typeof data.username === 'string' ? data.username.trim() : ''
  const boards: PinterestBoard[] = []
  const seenBoards = new Set<string>()
  if (Array.isArray(data.boards)) {
    for (const item of data.boards) {
      if (!item || typeof item !== 'object') continue
      const rec = item as Record<string, unknown>
      const rawId = typeof rec.id === 'string' ? rec.id.trim() : ''
      const name = typeof rec.name === 'string' ? rec.name.trim() : ''
      if (!rawId || !name) continue
      const key = normalizeBoardKey(rawId)
      if (seenBoards.has(key)) continue
      seenBoards.add(key)
      const pinCount = typeof rec.pinCount === 'number' && Number.isFinite(rec.pinCount) ? rec.pinCount : undefined
      boards.push({ id: normalizeBoardId(rawId), name, kind: 'board', ...(pinCount !== undefined ? { pinCount } : {}) })
    }
  }
  const sections: PinterestBoard[] = []
  const seenSections = new Set<string>()
  if (Array.isArray(data.sections)) {
    for (const item of data.sections) {
      if (!item || typeof item !== 'object') continue
      const rec = item as Record<string, unknown>
      const rawId = typeof rec.id === 'string' ? rec.id.trim() : ''
      const name = typeof rec.name === 'string' ? rec.name.trim() : ''
      const parentBoardId = typeof rec.parentBoardId === 'string' ? normalizeBoardId(rec.parentBoardId) : ''
      if (!rawId || !name || !parentBoardId) continue
      const key = normalizeBoardKey(rawId)
      if (seenSections.has(key)) continue
      seenSections.add(key)
      const pinCount = typeof rec.pinCount === 'number' && Number.isFinite(rec.pinCount) ? rec.pinCount : undefined
      sections.push({ id: normalizeBoardId(rawId), name, kind: 'section', parentBoardId, ...(pinCount !== undefined ? { pinCount } : {}) })
    }
  }
  return { ok, loggedIn, username, boards, sections }
}

/** 按归一化路径合并 API 与 DOM 抓到的图板（保留 API 优先元数据并补入 DOM 独有图板）。 */
export function mergePinterestBoards(
  apiBoards: readonly PinterestBoard[],
  domBoards: readonly PinterestBoard[],
): PinterestBoard[] {
  const out: PinterestBoard[] = []
  const seen = new Set<string>()
  for (const board of [...apiBoards, ...domBoards]) {
    const key = normalizeBoardKey(board.id)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...board, id: normalizeBoardId(board.id) })
  }
  return out
}

export function mergePinterestSections(
  apiSections: readonly PinterestBoard[],
  domSections: readonly PinterestBoard[],
): PinterestBoard[] {
  const out: PinterestBoard[] = []
  const seen = new Set<string>()
  for (const sec of [...apiSections, ...domSections]) {
    const key = normalizeBoardKey(sec.id)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...sec, id: normalizeBoardId(sec.id) })
  }
  return out
}
