import assert from 'node:assert/strict'

async function captureDock(page, file) {
  const bar = page.locator('[data-canvas-toolbar]')
  const box = await bar.boundingBox()
  const image = await page.screenshot({ path: file })
  return page.evaluate(async ({ png, box }) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + png
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const sample = (x, y) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3).join(',')
    const shell = getComputedStyle(document.querySelector('[data-app-shell]')).backgroundColor.match(/\d+/g).join(',')
    const bar = document.querySelector('[data-canvas-toolbar]')
    const base = bar.querySelector('[data-toolbar-cradle]')
    const orb = bar.querySelector('[data-agent-orb]')
    const mid = box.x + box.width / 2
    const rects = [...bar.querySelectorAll('[data-toolbar-icon]')].map(el => el.getBoundingClientRect())
    const ball = orb.getBoundingClientRect()
    const left = rects[0], right = rects.at(-1)
    // 两端肩弧的圆心是端钮中心，45°方向分别向圆内、圆外取样。
    const shoulders = [[left, -1], [right, 1]].map(([rect, sign]) => {
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
      return [sample(x + sign * 15, y - 15), sample(x + sign * 20, y - 20)]
    })
    return {
      shell, shoulders, rail: sample(mid + 240, box.y + 52),
      groove: sample(mid, ball.bottom + 1), below: sample(mid, ball.bottom + 6),
      centerDelta: Math.abs(ball.x + ball.width / 2 - mid), count: rects.length,
      buttonHit: rects.every(rect => document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2)?.closest('[data-toolbar-tool]')),
      baseBorder: getComputedStyle(base).borderTopWidth, border: getComputedStyle(orb).borderTopWidth,
      overflow: document.documentElement.scrollWidth > innerWidth,
    }
  }, {png:image.toString('base64'), box})
}

export async function checkToolbarCradle(browser, {newCtx, createProject, out}) {
  for (const viewport of [{width:1440,height:900}, {width:1024,height:700}]) {
    for (const theme of ['dark','light']) {
      const ctx = await newCtx(browser, { viewport })
      try {
        await ctx.addInitScript(theme => {
          localStorage.setItem('flow:theme',theme)
          localStorage.setItem('flow:onboarded','1')
          localStorage.setItem('flow:canvasGuideDismissed','1')
          localStorage.setItem('qinghua.canvas.agentShell.v2', JSON.stringify({width:420,orb:{x:1,y:1}}))
        },theme)
        const page = await ctx.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await createProject(page)
        const orb = page.locator('[data-canvas-toolbar] [data-agent-orb]')
        await orb.waitFor()
        await page.mouse.move(450,180)
        await page.waitForTimeout(400)
        const d = await captureDock(page, `${out}/1294-${viewport.width}-${theme}.png`)
        assert.equal(d.count,7)
        assert.ok(d.buttonHit && d.centerDelta <= 1 && !d.overflow, JSON.stringify(d))
        assert.equal(d.rail,d.shell)
        assert.equal(d.below,d.shell)
        assert.notEqual(d.groove,d.shell)
        assert.equal(d.baseBorder,'0px')
        assert.equal(d.border,'0px')
        for (const [inside,outside] of d.shoulders) {
          assert.equal(inside,d.shell)
          assert.notEqual(outside,d.shell)
        }

        const initial = await orb.boundingBox()
        await page.mouse.move(initial.x+27,initial.y+27)
        await page.mouse.down()
        await page.mouse.move(initial.x+120,initial.y-80,{steps:5})
        await page.mouse.up()
        assert.deepEqual(await orb.boundingBox(), initial)
        assert.equal(await orb.getAttribute('aria-expanded'),'false')
        // 在 click 冒泡时取样，避免等待面板布局后错过短动画。
        await orb.evaluate(el => document.addEventListener('click', () => {
          el.dataset.testBounce = String(el.getAnimations().filter(a => a.effect?.target === el).length)
        }, {once:true}))
        await orb.click()
        assert.equal(await orb.getAttribute('data-test-bounce'),'1')
        await page.locator('[data-agent-shell-panel][data-agent-shell-open=true]').waitFor()
        await page.waitForTimeout(400)
        const surface = await page.locator('[data-canvas-surface]').boundingBox()
        const openOrb = await orb.boundingBox()
        assert.ok(Math.abs(openOrb.x + openOrb.width/2 - surface.x - surface.width/2) <= 1)
        await page.emulateMedia({reducedMotion:'reduce'})
        await orb.focus()
        await page.keyboard.press('Enter')
        assert.equal(await orb.getAttribute('aria-expanded'),'false')
        assert.equal(await orb.evaluate(el => el.getAnimations().length),0)
        assert.deepEqual(errors,[])
      } finally {
        await ctx.close()
      }
    }
  }
}
