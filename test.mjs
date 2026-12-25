import {chromium,webkit} from 'playwright'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

for (const engine of [chromium,webkit]) {
  const browser = await engine.launch(engine===chromium?{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}: {})
  try {
    const page = await browser.newPage({viewport:engine===webkit?{width:390,height:844}:{width:1200,height:850}})
    const requests = []
    page.on('request',r=>requests.push([r.method(),r.url()]))
    page.on('pageerror',console.error)
    page.on('console',m=>{if(m.type()==='error')console.log(m.text())})
    const site = process.env.SITE ?? 'http://127.0.0.1:4178'
    await page.goto(site)
    const fixture = await readFile('astronaut.png')
    const pair = await page.evaluate(async bytes => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 320
      for (const x of [0,320]) canvas.getContext('2d').drawImage(image,64,0,320,320,x,0,320,320)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    }, new Uint8Array(fixture))
    const jpg = Buffer.from(pair,'base64')
    const tag = Buffer.from('Exif\0\0PRIVATE_LOCATION')
    const buffer = Buffer.concat([jpg.subarray(0,2),Buffer.from([255,225,0,tag.length+2]),tag,jpg.subarray(2)])
    await page.setInputFiles('#file',{name:'private.jpg',mimeType:'image/jpeg',buffer})
    await page.waitForSelector('#editor')
    console.log(engine.name(),await page.innerText('#status'),await page.locator('.mark').count())
    assert.equal(await page.locator('.mark').count(),2)
    const detail = () => page.locator('canvas').evaluate(canvas => {
      const ctx = canvas.getContext('2d')
      return [0,320].flatMap(offset => [[127,78,64,62],[140,36,40,20],[80,145,18,22]].map(([x,y,w,h]) => {
        const rgb = ctx.getImageData(x+offset,y,w,h).data
        let variation = 0
        for (let i=4; i<rgb.length; i+=4) variation += Math.abs(rgb[i]-rgb[i-4])
        return variation/(w*h)
      }))
    })
    const before = await detail()
    await page.click('#draw')
    const box = await page.locator('canvas').boundingBox()
    for (const [x,y] of [[.15,.2],[.35,.2],[.35,.5],[.15,.5]]) {
      await page.mouse.move(box.x+x*box.width,box.y+y*box.height)
      if (x===.15 && y===.2) await page.mouse.down()
    }
    await page.mouse.up()
    const drawn = await detail()
    assert.ok(drawn[0]<before[0]*.35)
    assert.equal(drawn[3],before[3])
    assert.ok(await page.isEnabled('#save'))
    await page.click('#undo')
    assert.deepEqual(await detail(),before)
    assert.ok(await page.isDisabled('#save'))
    await page.click('#tap')
    await page.locator('.mark').first().click()
    assert.doesNotMatch(await page.innerText('#count'),/Approximate/)
    const first = await detail()
    assert.equal([0,3].filter(i=>first[i]===before[i]).length,1)
    assert.equal(first[2],before[2])
    assert.equal(first[5],before[5])
    await page.locator('canvas').click({position:{x:30,y:30}})
    assert.equal(await page.locator('.mark[aria-pressed=true]').count(),2)
    assert.match(await page.innerText('#count'),/Approximate/)
    await page.click('#all')
    const normal = await detail()
    await page.locator('#size').press('End')
    assert.ok((await detail())[2]<normal[2]*.5)
    await page.locator('#size').press('Home')
    assert.deepEqual(await detail(),normal)
    assert.equal(await page.locator('.mark[aria-pressed=true]').count(),3)
    const download = page.waitForEvent('download',{timeout:6000})
    await page.click('#save')
    const file = await download
    const data = await readFile(await file.path())
    assert.equal(file.suggestedFilename(),'photo.jpg')
    assert.ok(!data.includes('PRIVATE_LOCATION'))
    assert.equal(data.readUInt16BE(4),62)
    assert.equal(data.toString('ascii',50,66),'Generic\0Cam 001\0')
    assert.ok(requests.every(([method,url])=>method==='GET'&&url.startsWith(site+'/')))
    await page.click('#reset')
    await page.setInputFiles('#file',{name:'photo.jpg',mimeType:'image/jpeg',buffer:data})
    await page.waitForSelector('#editor')
    const after = await detail()
    for (const i of [0,1,3,4]) assert.ok(after[i]<before[i]*.35)
    assert.deepEqual(await page.locator('canvas').evaluate(c=>[c.width,c.height]),[640,320])
  } finally { await browser.close() }
}
