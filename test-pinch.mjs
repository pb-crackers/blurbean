import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
  await page.goto(process.env.SITE ?? 'http://127.0.0.1:4178')
  await page.setInputFiles('#file','astronaut.png')
  await page.waitForSelector('#editor')
  assert.equal(await page.locator('#editor h1').count(),0)
  assert.ok((await page.locator('#stage').boundingBox()).width >= 365)
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
  const cdp = await page.context().newCDPSession(page)
  for (const mode of ['#tap','#draw']) {
    await page.tap(mode)
    const box = await page.locator('#stage').boundingBox()
    const touch = (type,...xs)=>cdp.send('Input.dispatchTouchEvent',{
      type, touchPoints:xs.map((x,i)=>({x:box.x+x*box.width,y:box.y+box.height*.3,id:i+1}))
    })
    await touch('touchStart',.4)
    await touch('touchStart',.4,.6)
    for (let i=1; i<=10; i++) await touch('touchMove',.4-i*.025,.6+i*.025)
    await touch('touchEnd')
    assert.ok((await page.locator('canvas').boundingBox()).width>box.width*3)
    assert.ok(await page.isDisabled('#undo'),'Pinching must not edit a face or draw a shape')
    await page.focus('#stage')
    await page.keyboard.press('0')
    assert.ok(Math.abs((await page.locator('canvas').boundingBox()).width-box.width)<1)
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
    await page.mouse.wheel(0,-200)
    await page.waitForFunction(w=>document.querySelector('canvas').getBoundingClientRect().width>w*1.2,box.width)
    await page.keyboard.press('-')
    assert.ok(Math.abs((await page.locator('canvas').boundingBox()).width-box.width)<1)
  }
} finally {
  await browser.close()
}
