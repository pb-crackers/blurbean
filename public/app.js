import {openPhoto, isHeic, isSupportedSize} from './heic.js'
import {recordExport} from './counter.js'
import {makeHead, prepareHeads} from './blur.js'
const $ = selector => document.querySelector(selector)
const canvas = $('canvas')
const stage = $('#stage'), status = $('#status'), save = $('#save')
const view = $('#photoView'), edits = []
let shapes = []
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
    setDraw(!faces.length)
    if (!faces.length) status.textContent = 'No faces detected. Draw around the area you want to blur.'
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
  edits.length = 0
  shapes = []
  pointers.clear()
  setZoom(1)
  setDraw(false)
  photo?.close()
  photo = null
  faces = []
  canvas.width = canvas.height = 1
  view.replaceChildren(canvas)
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
  for (const face of faces) {
    if (!face.on) continue
    face.paint ??= makeHead(photo,face,faces)
    face.paint(ctx)
  }
  for (const draw of shapes) draw(ctx)
}

function render() {
  const {width:w,height:h} = photo
  paint(canvas)
  view.replaceChildren(canvas)
  faces.forEach((face,i) => {
    const {x,y,on,r} = face
    const mark = document.createElement('button')
    mark.className = 'mark'
    mark.setAttribute('aria-label','Blur Face '+(i+1))
    mark.setAttribute('aria-pressed',on)
    Object.assign(mark.style,{left:x/w*100+'%',top:y/h*100+'%',width:2*r/w*100+'%',height:2*r/h*100+'%'})
    mark.onclick = event => {
      event.stopPropagation()
      remember()
      if (face.manual) faces.splice(i,1)
      else face.on = !on
      render()
      if (!event.detail) view.children[i+1]?.focus()
    }
    view.append(mark)
  })
  $('#undo').disabled = !edits.length
  const n = faces.filter(f=>f.on).length + shapes.length
  const label = shapes.length ? (n === 1 ? 'Area' : 'Areas') : (n === 1 ? 'Face' : 'Faces')
  $('#count').textContent = n+' '+label+' Blurred · '+(faces.some(f=>f.on && f.fallback)
    ? 'Approximate outline used. Check coverage.' : 'Check all faces before sharing.')
  save.disabled = !n
  $('#preview').disabled = save.disabled
  $('#clear').disabled = !n
  $('#all').disabled = faces.every(f=>f.on)
}
let points, guide
function setDraw(active) {
  points = null
  guide?.remove()
  stage.classList.toggle('drawing',active)
  $('#tap').setAttribute('aria-pressed',!active)
  $('#draw').setAttribute('aria-pressed',active)
  $('#hint').textContent = active ? 'Trace an area to blur it. Use two fingers to zoom or pan.' : 'Tap a face to blur it. Pinch to zoom or drag to pan.'
}
$('#tap').onclick = () => setDraw(false)
$('#draw').onclick = () => setDraw(true)
// Save selections and reusable mask references, never copies of the full photo.
function remember() {
  edits.push({faces:faces.map(face=>({...face})), shapes:shapes.slice()})
  status.textContent = ''
}
$('#undo').onclick = () => {
  const previous = edits.pop()
  faces = previous.faces
  shapes = previous.shapes
  status.textContent = ''
  render()
}

// Transform only the preview. Markers, taps and strokes stay in image coordinates.
let zoom = 1, panX = 0, panY = 0, moved = false
const pointers = new Map()
function setZoom(value, x=0, y=0) {
  zoom = Math.min(6,Math.max(1,value))
  const limitX = stage.clientWidth * (zoom-1)/2
  const limitY = stage.clientHeight * (zoom-1)/2
  panX = Math.max(-limitX,Math.min(limitX,x))
  panY = Math.max(-limitY,Math.min(limitY,y))
  view.style.transform = 'translate('+panX+'px,'+panY+'px) scale('+zoom+')'
  stage.classList.toggle('zoomed',zoom>1)
  $('#fit').textContent = +zoom.toFixed(1)+'×'
  $('#fit').disabled = $('#zoomOut').disabled = zoom === 1
  $('#zoomIn').disabled = zoom === 6
}
$('#zoomIn').onclick = () => {
  const factor = Math.min(2,6/zoom)
  setZoom(zoom*factor,panX*factor,panY*factor)
}
$('#zoomOut').onclick = () => setZoom(zoom/2,panX/2,panY/2)
$('#fit').onclick = () => setZoom(1)
stage.onkeydown = event => {
  const step = {ArrowLeft:[48,0],ArrowRight:[-48,0],ArrowUp:[0,48],ArrowDown:[0,-48]}[event.key]
  if (zoom>1 && step) {
    event.preventDefault()
    setZoom(zoom,panX+step[0],panY+step[1])
  }
}
new ResizeObserver(()=>setZoom(zoom,panX,panY)).observe(stage)
stage.onpointerdown = event => {
  if (event.button !== 0 || pointers.size >= 2) return
  event.target.setPointerCapture(event.pointerId)
  moved = pointers.size > 0
  pointers.set(event.pointerId,event)
  if (moved) {
    points = null
    guide?.remove()
  }
}
stage.onpointermove = event => {
  const last = pointers.get(event.pointerId)
  if (!last) return
  if (points) {
    pointers.set(event.pointerId,event)
    return
  }
  const dx = event.clientX-last.clientX, dy = event.clientY-last.clientY
  if (pointers.size === 2) {
    const other = [...pointers.values()].find(p=>p!==last)
    const distance = p=>Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY)
    const next = Math.max(1,Math.min(6,zoom*distance(event)/Math.max(1,distance(last))))
    const rect = stage.getBoundingClientRect()
    // Keep the stationary finger over the same point while the other moves.
    const x = other.clientX-rect.left-rect.width/2
    const y = other.clientY-rect.top-rect.height/2
    setZoom(next,x+(panX-x)*next/zoom,y+(panY-y)*next/zoom)
  } else if (zoom>1) {
    if (!moved && Math.hypot(dx,dy)<5) return
    moved = true
    setZoom(zoom,panX+dx,panY+dy)
  }
  pointers.set(event.pointerId,event)
}
stage.onpointerup = stage.onpointercancel = event => pointers.delete(event.pointerId)
stage.addEventListener('click',event=>{
  if (event.detail && moved) event.stopPropagation()
},true)

function addPoint(event) {
  const rect = canvas.getBoundingClientRect()
  const x = Math.max(0,Math.min(rect.width,event.clientX-rect.left))
  const y = Math.max(0,Math.min(rect.height,event.clientY-rect.top))
  const point = guide.createSVGPoint()
  point.x = x/zoom
  point.y = y/zoom
  guide.firstChild.points.appendItem(point)
  points.push([x*photo.width/rect.width,y*photo.height/rect.height])
}
canvas.onpointerdown = event => {
  if (!stage.classList.contains('drawing') || !event.isPrimary || event.button !== 0) return
  guide = document.createElementNS('http://www.w3.org/2000/svg','svg')
  guide.append(document.createElementNS(guide.namespaceURI,'polygon'))
  view.append(guide)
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
  if (paint) {
    remember()
    shapes.push(paint)
  }
  status.textContent = paint ? '' : 'Trace around the area you want to blur.'
  points = null
  render()
}
canvas.onclick = event => {
  if (stage.classList.contains('drawing')) return
  const rect = canvas.getBoundingClientRect()
  remember()
  faces.push({x:(event.clientX-rect.left)*photo.width/rect.width,y:(event.clientY-rect.top)*photo.height/rect.height,r:Math.min(photo.width,photo.height)*.105,on:true,manual:true})
  render()
}
$('#reset').onclick = reset
$('#all').onclick = () => { remember(); faces.forEach(f=>f.on=true); render() }
$('#clear').onclick = () => { remember(); shapes.length = 0; faces = faces.filter(f=>!f.manual); faces.forEach(f=>f.on=false); render() }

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
