import assert from 'node:assert/strict'

async function captureFloatingDock(page, file) {
  const bar = page.locator('[data-canvas-toolbar]')
  const box = await bar.boundingBox()
  await page.screenshot({ path: file })
  return page.evaluate(({ box }) => {
    const surface = document.querySelector('[data-canvas-surface]').getBoundingClientRect()
    const bar = document.querySelector('[data-canvas-toolbar]')
    const barStyle = getComputedStyle(bar)
    const barRect = bar.getBoundingClientRect()
    const rects = [...bar.querySelectorAll('[data-toolbar-icon]')].map((el) => el.getBoundingClientRect())
    const cat = document.querySelector('[data-canvas-cat-pet][data-canvas-agent]')
    const catRect = cat?.getBoundingClientRect() ?? null
    return {
      hasCradle: Boolean(bar.querySelector('[data-toolbar-cradle]')),
      hasOrb: Boolean(document.querySelector('[data-agent-orb]')),
      borderRadius: barStyle.borderRadius,
      borderTopWidth: barStyle.borderTopWidth,
      bottomGap: surface.bottom - barRect.bottom,
      centerDelta: Math.abs(box.x + box.width / 2 - (surface.left + surface.width / 2)),
      count: rects.length,
      buttonHit: rects.every(
        (rect) => document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('[data-toolbar-icon]'),
      ),
      catPresent: Boolean(cat && catRect && catRect.width >= 96 && catRect.height >= 96),
      catOverlapToolbar: Boolean(
        catRect &&
          catRect.right > barRect.left + 8 &&
          catRect.left < barRect.right - 8 &&
          catRect.bottom > barRect.top + 8,
      ),
      overflow: document.documentElement.scrollWidth > innerWidth,
    }
  }, { box })
}

export async function checkToolbarCradle(browser, { newCtx, createProject, out }) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }]) {
    for (const theme of ['dark', 'light']) {
      const ctx = await newCtx(browser, { viewport })
      try {
        await ctx.addInitScript((t) => {
          localStorage.setItem('flow:theme', t)
          localStorage.setItem('flow:onboarded', '1')
          localStorage.setItem('flow:canvasGuideDismissed', '1')
          localStorage.setItem('qinghua.canvas.agentShell.v2', JSON.stringify({ width: 420 }))
        }, theme)
        const page = await ctx.newPage()
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        await createProject(page)
        const cat = page.locator('[data-canvas-cat-pet][data-canvas-agent]')
        await cat.waitFor()
        await page.mouse.move(450, 180)
        await page.waitForTimeout(350)

        const d = await captureFloatingDock(page, `${out}/1305-${viewport.width}-${theme}.png`)
        assert.equal(d.hasCradle, false)
        assert.equal(d.hasOrb, false)
        assert.equal(d.count, 7)
        assert.ok(d.buttonHit && d.centerDelta <= 2 && !d.overflow, JSON.stringify(d))
        assert.ok(d.bottomGap >= 14, JSON.stringify(d))
        assert.notEqual(d.borderTopWidth, '0px')
        assert.ok(d.catPresent && !d.catOverlapToolbar, JSON.stringify(d))

        // 拖拽 >= 6px 触发拎背态，不应误触展开 Agent
        const initial = await cat.boundingBox()
        await page.mouse.move(initial.x + initial.width / 2, initial.y + 36)
        await page.mouse.down()
        await page.mouse.move(initial.x + initial.width / 2 - 40, initial.y - 120, { steps: 6 })
        assert.equal(await cat.getAttribute('data-canvas-cat-mode'), 'drag')
        await page.mouse.up()
        assert.equal(await cat.getAttribute('aria-expanded'), 'false')
        await page.waitForTimeout(850)

        // 短按切换展开 Agent
        await cat.click()
        await page.locator('[data-agent-shell-panel][data-agent-shell-open=true]').waitFor()
        assert.equal(await cat.getAttribute('aria-expanded'), 'true')

        // reduced-motion 下键盘回车可收起且无动画残留
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await cat.focus()
        await page.keyboard.press('Enter')
        assert.equal(await cat.getAttribute('aria-expanded'), 'false')
        assert.deepEqual(errors, [])
      } finally {
        await ctx.close()
      }
    }
  }
}
