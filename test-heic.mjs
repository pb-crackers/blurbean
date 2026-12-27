import {chromium,webkit} from 'playwright'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

// Synthetic 128×64 red/blue test image encoded with macOS sips.
const bytes = await readFile('fixtures/red-blue.heic')
const site = process.env.SITE ?? 'http://127.0.0.1:4178'
for (const engine of [chromium,webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage()
    const requests = []
    page.on('request',request=>requests.push(request))
    page.on('pageerror',console.error)
    await page.goto(site)
    assert.ok(requests.every(r=>!r.url().includes('libheif')))
    const [width,height,left,right] = await page.evaluate(async data=>{
      const {isHeic,openPhoto} = await import('./heic.js')
      const file = new File([data],'test.HEIC')
      if (!isHeic(file) || !isHeic({type:'image/heif'})) throw Error('HEIF not recognized')
      const photo = await openPhoto(file)
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(photo,0,0)
      return [photo.width,photo.height,...[32,96].map(x=>ctx.getImageData(x,32,1,1).data[0])]
    },new Uint8Array(bytes))
    console.log(engine.name(),requests.some(r=>r.url().endsWith('libheif-bundle.mjs')) ? 'Wasm' : 'native',width,height)
    assert.deepEqual([width,height],[128,64])
    assert.ok(left > 200 && right < 55)
    assert.ok(requests.every(r=>r.method()==='GET' && r.url().startsWith(site+'/')))
    await assert.rejects(page.evaluate(async ()=>{
      const {openPhoto} = await import('./heic.js')
      await openPhoto(new File(['malformed'],'bad.heif'))
    }),/Cannot decode HEIF/)
  } finally { await browser.close() }
}
