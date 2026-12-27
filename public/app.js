import {openPhoto, isHeic, isSupportedSize} from './heic.js'
import {recordExport} from './counter.js'
import {makeHead, prepareHeads} from './blur.js'
const $ = selector => document.querySelector(selector)
const canvas = $('canvas')
const stage = $('#stage'), status = $('#status'), save = $('#save')
const shapes = []
let photo, detector, faces = [], busy = false
let counted = false
function showDetails(technical) {
  $('#overview').setAttribute('aria-pressed',!technical)
  $('#tech').setAttribute('aria-pressed',technical)
  $('#summary').hidden = technical
  $('#details').hidden = !technical
}
$('#privacy').onclick = () => {
  showDetails(false)
  $('dialog').showModal()
}
$('#overview').onclick = () => showDetails(false)
$('#tech').onclick = () => showDetails(true)
$('#choose').onclick = () => $('#file').click()
$('#file').onchange = event => load(event.target.files[0])
for (const name of ['dragover','dragleave','drop']) {
  window.addEventListener(name, event => {
    event.preventDefault()
    $('#drop').classList.toggle('over', name === 'dragover')
    if (name === 'drop') load(event.dataTransfer.files[0])
  })
}

async function detect(scale) {
  if (!detector) {
    const {FaceDetector, FilesetResolver} = await import('./vision_bundle.mjs')
    detector = await FaceDetector.createFromOptions(await FilesetResolver.forVisionTasks('./wasm'), {
      baseOptions:{modelAssetPath:'./face.tflite'}, minDetectionConfidence:0.4
    })
  }
  const preview = canvas
  preview.getContext('2d').drawImage(photo,0,0,preview.width,preview.height)
  const found = []
  function scan(image,left,top) {
    for (const {boundingBox:b,categories} of detector.detect(image).detections) {
      const x = (left+b.originX+b.width/2)/scale
      const y = (top+b.originY+b.height*.44)/scale
      const r = Math.max(b.width,b.height)*.68/scale
      if (image !== preview && (categories[0].score < .56 || r*scale > image.width*.31)) continue
      if (!found.some(f=>Math.hypot(x-f.x,y-f.y)<Math.max(f.r,r)*.8)) {
        found.push({x,y,r,on:false})
      }
    }
  }
  scan(preview,0,0)
  // Overlap crops so small heads near tile boundaries get a full view.
  const {width,height} = preview
  const tile = document.createElement('canvas')
  const side = Math.ceil(Math.max(width,height)*.4)
  tile.width = Math.min(width,side)
  tile.height = Math.min(height,side)
  const cols = Math.ceil((width-tile.width)/(.65*side))
  const rows = Math.ceil((height-tile.height)/(.65*side))
  for (let row=0; row<=rows; row++) for (let col=0; col<=cols; col++) {
    if (!col) await new Promise(resolve=>setTimeout(resolve,0))
    const left = Math.round((width-tile.width)*col/(cols||1))
    const top = Math.round((height-tile.height)*row/(rows||1))
    tile.getContext('2d').drawImage(preview,-left,-top)
    scan(tile,left,top)
  }
  return found
}

async function load(file) {
  if (!file || busy || photo) return
  $('#file').value = ''
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) && !isHeic(file)) {
    status.textContent = 'Choose a JPG, PNG, WebP or HEIC photo.'
    return
  }
  busy = $('#choose').disabled = true
  status.textContent = 'Finding faces on this device…'
  try {
    photo = await openPhoto(file)
    if (!isSupportedSize(photo.width,photo.height)) throw Error()
    const scale = Math.min(1,1400/Math.max(photo.width,photo.height))
    canvas.width = Math.max(1,Math.round(photo.width*scale))
    canvas.height = Math.max(1,Math.round(photo.height*scale))
    const [detection, tracing] = await Promise.allSettled([detect(scale),prepareHeads()])
    faces = detection.value ?? []
    if (!faces.length) status.textContent = 'Tap the photo to blur a missed face.'
    else if (tracing.status === 'rejected') status.textContent = 'Head tracing unavailable. Check the approximate blur areas.'
    else status.textContent = ''
    $('#home').hidden = true
    $('#editor').hidden = false
    render()
  } catch {
    reset()
    status.textContent = 'Couldn’t open this image. Try a smaller photo (up to 32 MP).'
  } finally {
    busy = $('#choose').disabled = false
  }
}

function reset() {
  counted = false
  shapes.length = 0
  setDraw(false)
  photo?.close()
  photo = null
  faces = []
  canvas.width = canvas.height = 1
  stage.replaceChildren(canvas)
  $('#size').value = 1
  $('#editor').hidden = true
  $('#home').hidden = false
  status.textContent = ''
}

function paint(target) {
  const ctx = target.getContext('2d')
  ctx.setTransform(target.width/photo.width,0,0,target.height/photo.height,0,0)
  ctx.fillStyle = 'white'
  ctx.fillRect(0,0,photo.width,photo.height)
  ctx.drawImage(photo,0,0)
  const size = Number($('#size').value)
  for (const face of faces) {
    if (!face.on) continue
    face.paint ??= makeHead(photo,face,faces)
    face.paint(ctx,size)
  }
  for (const draw of shapes) draw(ctx,size)
}

function render() {
  if (status.textContent.startsWith("Copy ready")) status.textContent = ""
  const {width:w,height:h} = photo
  paint(canvas)
  stage.replaceChildren(canvas)
  faces.forEach((face,i) => {
    const {x,y,on,r} = face
    const mark = document.createElement('button')
    mark.className = 'mark'
    mark.setAttribute('aria-label','Blur face '+(i+1))
    mark.setAttribute('aria-pressed',on)
    Object.assign(mark.style,{left:x/w*100+'%',top:y/h*100+'%',width:2*r/w*100+'%',height:2*r/h*100+'%'})
    mark.onclick = event => {
      event.stopPropagation()
      if (face.manual) faces.splice(i,1)
      else face.on = !on
      render()
      if (!event.detail) stage.children[i+1]?.focus()
    }
    stage.append(mark)
  })
  $('#undo').disabled = !shapes.length
  const n = faces.filter(f=>f.on).length + shapes.length
  $('#count').textContent = n+' blurred · '+(faces.some(f=>f.on && f.fallback)
    ? 'Approximate outline used. Check coverage.' : 'Check all faces before sharing.')
  save.disabled = !n
  $('#all').disabled = faces.every(f=>f.on)
}
let points, guide
function setDraw(active) {
  points = null
  guide?.remove()
  stage.classList.toggle('drawing',active)
  $('#tap').setAttribute('aria-pressed',!active)
  $('#draw').setAttribute('aria-pressed',active)
  $('#hint').textContent = active ? 'Trace around an area. Release to close and blur it.' : 'Tap a face to blur it or draw around a missed area.'
}
$('#tap').onclick = () => setDraw(false)
$('#draw').onclick = () => setDraw(true)
$('#undo').onclick = () => { shapes.pop(); render() }

function addPoint(event) {
  const rect = canvas.getBoundingClientRect()
  const x = Math.max(0,Math.min(rect.width,event.clientX-rect.left))
  const y = Math.max(0,Math.min(rect.height,event.clientY-rect.top))
  const point = guide.createSVGPoint()
  point.x = x
  point.y = y
  guide.firstChild.points.appendItem(point)
  points.push([x*photo.width/rect.width,y*photo.height/rect.height])
}
canvas.onpointerdown = event => {
  if (!stage.classList.contains('drawing') || !event.isPrimary || event.button !== 0) return
  canvas.setPointerCapture(event.pointerId)
  guide = document.createElementNS('http://www.w3.org/2000/svg','svg')
  guide.append(document.createElementNS(guide.namespaceURI,'polygon'))
  stage.append(guide)
  points = []
  addPoint(event)
}
canvas.onpointermove = event => {
  if (points && event.isPrimary) addPoint(event)
}
canvas.onlostpointercapture = () => {
  points = null
  guide?.remove()
}
canvas.onpointerup = event => {
  if (!points || !event.isPrimary) return
  addPoint(event)
  const path = new Path2D()
  let left=photo.width, top=photo.height, right=0, bottom=0
  for (const [x,y] of points) {
    path.lineTo(x,y)
    left=Math.min(left,x); right=Math.max(right,x)
    top=Math.min(top,y); bottom=Math.max(bottom,y)
  }
  path.closePath()
  const r = Math.max(right-left,bottom-top)*.4
  const paint = r>1 && makeHead(photo,{x:(left+right)/2,y:(top+bottom)/2,r,path},faces)
  if (paint) shapes.push(paint)
  status.textContent = paint ? '' : 'Trace around the area you want to blur.'
  points = null
  render()
}
canvas.onclick = event => {
  if (stage.classList.contains('drawing')) return
  const rect = canvas.getBoundingClientRect()
  faces.push({x:event.offsetX*photo.width/rect.width,y:event.offsetY*photo.height/rect.height,r:Math.min(photo.width,photo.height)*.105,on:true,manual:true})
  status.textContent = ''
  render()
}
$('#size').oninput = render
$('#reset').onclick = reset
$('#all').onclick = () => { faces.forEach(f=>f.on=true); render() }
$('#clear').onclick = () => { shapes.length = 0; faces = faces.filter(f=>!f.manual); faces.forEach(f=>f.on=false); render() }

const preview = $('#preview'), copy = $('#copy'), resultImage = $('#result')
const share = $('#share'), instructions = $('#instructions')
let prepared

function countExport() {
  if (counted) return
  counted = true
  recordExport()
}

function download(file) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  countExport()
}

async function exportPhoto(event) {
  const showPreview = event.currentTarget === preview
  $('#editor').inert = true
  status.textContent = 'Preparing your private copy…'
  try {
    const output = document.createElement('canvas')
    output.width = photo.width
    output.height = photo.height
    paint(output)
    const blob = await new Promise(resolve=>output.toBlob(resolve,'image/jpeg',.97))
    output.width = output.height = 1
    const {instance} = await WebAssembly.instantiateStreaming(fetch('./clean.wasm'))
    const {allocate,memory,clean} = instance.exports
    const input = new Uint8Array(await blob.arrayBuffer())
    const ptr = allocate(input.length)
    new Uint8Array(memory.buffer,ptr,input.length).set(input)
    const result = clean(ptr,input.length)
    if (!result) throw Error()
    const bytes = new Uint8Array(memory.buffer,Number(result & 0xffffffffn),Number(result>>32n))
    const file = new File([bytes],'photo.jpg',{type:'image/jpeg'})
    if (!showPreview) {
      download(file)
      status.textContent = 'Download requested. Original metadata replaced.'
      return
    }
    prepared = file
    resultImage.src = URL.createObjectURL(file)
    share.hidden = !navigator.share || !navigator.canShare?.({files:[file]})
    instructions.textContent = share.hidden
      ? 'Press and hold the photo for image options, or download the JPG.'
      : 'Tap Share Photo, then choose Save Image or your photos app if available.'
    status.textContent = ''
    copy.showModal()
    copy.scrollTop = 0
  } catch {
    status.textContent = 'Couldn’t verify the JPG. Nothing was downloaded. Try another browser.'
  } finally {
    $('#editor').inert = false
  }
}

save.onclick = preview.onclick = exportPhoto
$('#back').onclick = () => copy.close()
copy.onclose = () => {
  URL.revokeObjectURL(resultImage.src)
  resultImage.removeAttribute('src')
  prepared = null
}
$('#download').onclick = () => {
  download(prepared)
  instructions.textContent = 'Download requested. Check your browser’s downloads.'
}
// The system sheet needs a fresh tap after the asynchronous full-size render.
share.onclick = async () => {
  const file = prepared
  share.disabled = true
  try {
    await navigator.share({files:[file]})
    if (prepared !== file) return
    countExport()
    instructions.textContent = 'Photo handed to the system. Check your chosen destination.'
  } catch (error) {
    if (prepared !== file) return
    instructions.textContent = error.name === 'AbortError'
      ? 'Sharing canceled. Your edits are still here.'
      : 'Sharing unavailable. Press and hold the photo or download the JPG.'
  } finally {
    share.disabled = false
  }
}
