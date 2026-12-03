import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'

/** #1292/#1293. Run through the real canvas with an isolated shared store. */
export async function checkCanvasSelectionPorts(browser, { newCtx, gotoProjects, createProject, storeBase, out }) {
  const phase = process.env.PORT_CAPTURE_PHASE === 'before' ? 'before' : 'after'
  const dir = out + '/selection-ports/' + phase
  mkdirSync(dir, { recursive: true })
  const ctx = await newCtx(browser)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  try {
    await gotoProjects(page)
    await createProject(page)
    await page.waitForURL(/\/canvas\//)
    const pid = new URL(page.url()).pathname.split('/').at(-1)
    await gotoProjects(page)
    const fixtures = [['a', 100, 145], ['b', 365, 190], ['c', 530, 380]]
    const rows = fixtures.map(([key, x, y]) => ({
      id: pid + key, projectId: pid, type: 'generation', title: key, parentId: null,
      x, y, w: 142, h: 115, disabled: false,
      data: { mode: 'image', prompt: '', linkedPromptNodeIds: [], channelId: '', model: '', thumbOrder: [], upstreamHidden: [] },
    }))
    const seeded = await fetch(storeBase + '/bulkPut', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ table: 'nodes', rows }),
    })
    assert.ok(seeded.ok, 'seed isolated canvas fixture')
    const results = []
    const node = k => page.locator('[data-node-id="' + pid + k + '"]')
    const open = () => page.locator('[data-flow-port-hit][data-port-open="1"]').evaluateAll(els => els.map(el => el.dataset.multiEndpoint || el.dataset.flowPortHit))
    const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    for (const [width, height] of [[1440,900],[1024,700]]) for (const theme of ['light','dark']) {
      await page.setViewportSize({ width, height })
      await page.evaluate(t => localStorage.setItem('flow:theme', t), theme)
      await page.goto(new URL('/canvas/'+pid,page.url()).href)
      await node('a').waitFor()
      await page.keyboard.press('Escape')
      await node('a').click({ position: { x: 35, y: 30 } })
      await node('b').click({ modifiers: ['Shift'], position: { x: 35, y: 30 } })
      await page.locator('[data-multi-select]').waitFor()
      const [a,b] = await Promise.all(['a','b'].map(k => node(k).boundingBox()))
      const gap = (a.x + a.width + b.x) / 2
      const y = (b.y + a.y + a.height) / 2
      const observed = []
      for (const x of [a.x+40, gap, b.x+40]) {
        await page.mouse.move(x,y)
        await frames()
        observed.push(await open())
      }
      await page.mouse.move(gap,y)
      await page.waitForTimeout(200)
      await page.screenshot({path: dir + '/' + width + '-' + theme + '-gap.png'})
      const centers = await page.locator('[data-multi-endpoint]').evaluateAll(els => els.map(el => {
        const r=(el.querySelector('[data-port-dot]') || el).getBoundingClientRect()
        return [r.x + r.width/2, r.y + r.height/2]
      }))
      if (phase === 'after') {
        for (const hits of observed) assert.deepEqual(hits.sort(), ['input','output'])
        assert.ok(centers[0][0] < a.x && centers[1][0] > b.x+b.width)
        const incoming = page.locator('[data-edge-target="' + pid + 'c"]')
        assert.equal(await incoming.count(), 0)
        await page.mouse.move(...centers[1])
        await frames()
        await page.mouse.down()
        const target = await node('c').boundingBox()
        await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:12})
        await page.mouse.up()
        await page.waitForFunction(id => new Set([...document.querySelectorAll('[data-edge-target="'+id+'c"]')].map(el => el.dataset.edgeSource)).size === 2,pid)
        // Each created edge has its own undo entry.
        for (let i = 0; i < 2 && await incoming.count(); i++) {
          await page.keyboard.press('Control+z')
          await frames()
        }
        assert.equal(await incoming.count(), 0)
      }
      await page.keyboard.press('Escape')
      // Shift the viewport so the old world coordinates sit over genuinely empty canvas.
      await page.mouse.move(a.x+25,b.y+b.height+100)
      await page.mouse.down({button:'middle'})
      await page.mouse.move(a.x+255,b.y+b.height+100,{steps:8})
      await page.mouse.up({button:'middle'})
      const startX = 160, startY = 210
      const beforePan = await node('a').boundingBox()
      assert.ok(beforePan.x - startX > 70, 'blank pan must begin outside the hover range')
      await page.mouse.move(startX,startY)
      await page.waitForTimeout(200)
      await page.evaluate(() => {
        window.__portTrace = []
        const surface = document.querySelector('[data-canvas-surface]')
        window.__portObserver = new MutationObserver(() => {
          const hits = [...surface.querySelectorAll('[data-port-open="1"]')]
          if (hits.length) window.__portTrace.push(hits.map(el=>el.dataset.flowPortHit))
        })
        window.__portObserver.observe(surface,{ subtree:true,attributes:true,attributeFilter:['data-port-open','data-viewport-moving'] })
      })
      await page.mouse.down()
      await page.mouse.move(startX+28,startY+12,{steps:12})
      await page.mouse.up()
      await frames()
      const trace = await page.evaluate(() => { window.__portObserver.disconnect(); return window.__portTrace })
      await page.screenshot({path: dir + '/' + width + '-' + theme + '-pan.png'})
      const afterPan = await node('a').boundingBox()
      assert.ok(afterPan.x - beforePan.x > 20, 'gesture must actually move the canvas')
      if (phase === 'after') {
        assert.deepEqual(await open(), [])
        await page.mouse.move(afterPan.x + 40, afterPan.y + 40)
        await frames()
        assert.deepEqual((await open()).sort(), [pid + 'a:input', pid + 'a:output'])
      }
      results.push({width,height,theme,observed,centers,trace})
      writeFileSync(dir+'/results.json', JSON.stringify(results,null,2))
      if (phase === 'after') assert.deepEqual(trace,[])
    }
    assert.deepEqual(errors,[])
  } catch (error) {
    console.error('Canvas page errors:', errors)
    throw error
  } finally { await ctx.close() }
}
