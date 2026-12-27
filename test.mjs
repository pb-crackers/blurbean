import {chromium,webkit} from 'playwright'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

for (const engine of [chromium,webkit]) {
  const browser = await engine.launch(engine===chromium?{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}: {})
  try {
    const page = await browser.newPage({hasTouch:engine===webkit,viewport:engine===webkit?{width:390,height:844}:{width:1200,height:850}})
    const requests = []
    page.on('request',r=>requests.push([r.method(),r.url(),r.postDataBuffer()]))
    page.on('pageerror',console.error)
    page.on('console',m=>{if(m.type()==='error')console.log(m.text())})
    const site = process.env.SITE ?? 'http://127.0.0.1:4178'
    const local = new URL(site).hostname === '127.0.0.1'
    if (!local) await page.route('**/api/blurs',route=>route.request().method()==='POST'
      ? route.fulfill({json:{total:1,photos:1}}) : route.continue())
    await page.goto(site)
    await page.waitForSelector('#total',{timeout:8000})
    const total = await page.locator('#total').boundingBox()
    const title = await page.locator('#home h1').boundingBox()
    const choose = await page.locator('#choose').boundingBox()
    assert.ok(choose.y >= title.y+title.height && total.y > choose.y+choose.height)
    assert.ok(choose.y+choose.height <= page.viewportSize().height)
    assert.ok(await page.isVisible('#story'))
    const {total:initial,photos} = await page.evaluate(()=>fetch('/api/blurs').then(r=>r.json()))
    const photoLine = n=>n===1 ? '1 Private Memory Scrubbed of Its Location Data' : n.toLocaleString()+' Private Memories Scrubbed of Their Location Data'
    for (const part of ['strong','span']) {
      assert.equal(await page.locator('#total '+part).evaluate(el=>getComputedStyle(el).color),'rgb(105, 70, 215)')
    }
    assert.equal(await page.innerText('#total small'),photoLine(photos))
    assert.equal(await page.locator('#steps li').count(),3)
    assert.match(await page.innerText('#total'),/Beans? Blurred/)
    await page.click('#privacy')
    await page.click('#tech')
    assert.ok(await page.isVisible('#details'))
    assert.ok(await page.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth))
    await page.click('#overview')
    await page.click('dialog form button')
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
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
    // Stub the OS sheet only. Exercise the real export path.
    await page.evaluate(()=>{
      Object.defineProperties(navigator,{
        canShare:{value:({files})=>files.length===1 && files[0].type==='image/jpeg',configurable:true},
        share:{value:async ({files})=>{
          window.shared = files[0]
          if (window.failShare) throw Error()
          if (!window.confirmShare) throw new DOMException('Canceled','AbortError')
        }}
      })
    })
    await page.setInputFiles('#file',{name:'private.jpg',mimeType:'image/jpeg',buffer})
    await page.waitForSelector('#editor')
    assert.ok(await page.isHidden('#story'))
    assert.ok(await page.isHidden('#total'))
    assert.ok(await page.isHidden('#steps'))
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
    await page.waitForSelector('#save:enabled')
    await page.click('#undo')
    assert.deepEqual(await detail(),before)
    assert.ok(await page.isDisabled('#save'))
    await page.click('#tap')
    await page.locator('.mark').first().click()
    assert.equal(await page.innerText('#count'),'1 Face Blurred')
    const first = await detail()
    assert.equal([0,3].filter(i=>first[i]===before[i]).length,1)
    assert.equal(first[2],before[2])
    assert.equal(first[5],before[5])
    await page.locator('canvas').click({position:{x:30,y:30}})
    assert.equal(await page.locator('.mark[aria-pressed=true]').count(),2)
    assert.equal(await page.innerText('#count'),'2 Faces Blurred')
    await page.click('#all')
    const normal = await detail()
    assert.equal(await page.locator('#size').count(),0)
    await page.click('#clear')
    assert.deepEqual(await detail(),before)
    await page.click('#undo')
    assert.deepEqual(await detail(),normal)
    await page.click('#undo')
    assert.equal(await page.locator('.mark[aria-pressed=true]').count(),2)
    await page.click('#undo')
    assert.deepEqual(await detail(),first)
    await page.click('#undo')
    assert.deepEqual(await detail(),before)
    if (engine===webkit) {
      // Hold a one-face render until the user has selected both faces.
      const held = new Promise(resolve=>{
        page.route('**/clean.wasm',route=>resolve(route),{times:1})
      })
      await page.locator('.mark').first().click()
      const route = await held
      await page.click('#all')
      assert.ok(await page.isDisabled('#save'))
      await route.continue()
    } else await page.click('#all')
    assert.equal(await page.locator('#copy,#preview,.zoom').count(),0)
    let shared
    if (engine===webkit) {
      await page.waitForSelector('#save:enabled')
      assert.equal(await page.innerText('#save'),'Save or Share')
      await page.click('#save')
      assert.ok(await page.evaluate(()=>!!window.shared))
      assert.ok(requests.every(([method])=>method==='GET'))
      assert.equal(await page.locator('.mark[aria-pressed=true]').count(),2)
      await page.evaluate(()=>{window.confirmShare=true})
      await Promise.all([page.waitForRequest(r=>r.method()==='POST'),page.click('#save')])
      shared = await page.evaluate(async ()=>({
        name:window.shared.name, bytes:Array.from(new Uint8Array(await window.shared.arrayBuffer()))
      }))
      assert.equal(shared.name,'photo.jpg')
      await page.evaluate(()=>{window.failShare=true})
      await page.click('#save')
    }
    assert.equal(await page.innerText('#save'),'Download')
    const download = page.waitForEvent('download',{timeout:6000})
    await page.click('#save')
    const file = await download
    const data = await readFile(await file.path())
    if (shared) assert.ok(data.equals(Buffer.from(shared.bytes)))
    assert.equal(file.suggestedFilename(),'photo.jpg')
    assert.ok(!data.includes('PRIVATE_LOCATION'))
    assert.equal(data.readUInt16BE(4),62)
    assert.equal(data.toString('ascii',50,66),'Generic\0Cam 001\0')
    if (local) await page.waitForFunction(value=>document.querySelector('#total strong').textContent===value.toLocaleString(),initial+2,{timeout:4000})
    if (local) assert.equal(await page.innerText('#total small'),photoLine(photos+1))
    const repeat = page.waitForEvent('download')
    await page.click('#save')
    await repeat
    assert.ok(requests.every(([,url])=>new URL(url).origin===site))
    assert.deepEqual(requests.filter(([method])=>method!=='GET'),[['POST',site+'/api/blurs',null]])
    await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{value:()=>false}))
    // Undo restores the same two blurs. Only the additional area counts.
    await page.click('#clear')
    await page.click('#undo')
    await page.locator('canvas').click({position:{x:30,y:30}})
    await Promise.all([page.waitForEvent('download'),page.click('#save')])
    if (local) await page.waitForFunction(value=>document.querySelector('#total strong').textContent===value.toLocaleString(),initial+3,{timeout:4000})
    if (local) assert.equal(await page.innerText('#total small'),photoLine(photos+1))
    await page.click('#reset')
    await page.setInputFiles('#file',{name:'photo.jpg',mimeType:'image/jpeg',buffer:data})
    await page.waitForSelector('#editor')
    const after = await detail()
    for (const i of [0,1,3,4]) assert.ok(after[i]<before[i]*.35)
    assert.deepEqual(await page.locator('canvas').evaluate(c=>[c.width,c.height]),[640,320])
    // Check preview coordinates against a full-size phone photo without sending test counts.
    await page.click('#reset')
    await page.route('**/api/blurs',route=>route.abort())
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width=4032
      canvas.height=3024
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='white'
      ctx.fillRect(0,0,4032,3024)
      ctx.fillStyle='black'
      for (const x of [1008,3024]) ctx.fillRect(x-32,1400,64,224)
      const blob=await new Promise(resolve=>canvas.toBlob(resolve))
      const transfer=new DataTransfer()
      transfer.items.add(new File([blob],'large.png',{type:'image/png'}))
      const input=document.querySelector('#file')
      input.files=transfer.files
      input.dispatchEvent(new Event('change'))
    })
    await page.waitForSelector('#editor')
    assert.equal(await page.locator('canvas').evaluate(c=>c.width),1400)
    assert.equal(await page.getAttribute('#draw','aria-pressed'),'true')
    const large = await page.locator('canvas').boundingBox()
    await page.mouse.move(large.x+.64*large.width,large.y+.35*large.height)
    await page.mouse.down()
    for (const [x,y] of [[.85,.35],[.85,.65],[.64,.65]]) {
      await page.mouse.move(large.x+x*large.width,large.y+y*large.height)
    }
    await page.mouse.up()
    const exported=page.waitForEvent('download')
    await page.click('#save')
    const result=await readFile(await (await exported).path())
    const [w,h,left,right]=await page.evaluate(async src=>{
      const img=new Image()
      img.src=src
      await img.decode()
      const ctx=document.createElement('canvas').getContext('2d')
      return [img.width,img.height,...[1008,3024].map(x=>{
        ctx.drawImage(img,x,1512,1,1,0,0,1,1)
        return ctx.getImageData(0,0,1,1).data[0]
      })]
    },'data:image/jpeg;base64,'+result.toString('base64'))
    assert.deepEqual([w,h],[4032,3024])
    assert.ok(left<10 && right>100)
    await page.click('#reset')
    await page.setInputFiles('#file','fixtures/red-blue.heic')
    await page.waitForSelector('#editor')
    await page.click('#tap')
    await page.locator('canvas').click({position:{x:32,y:32}})
    await page.waitForSelector('#save:enabled')
    assert.equal(await page.innerText('#save'),'Download')
    const fallback = page.waitForEvent('download')
    await page.click('#save')
    assert.equal((await fallback).suggestedFilename(),'photo.jpg')
  } finally { await browser.close() }
}
