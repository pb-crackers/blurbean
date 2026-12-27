import {openPhoto, isHeic, isSupportedSize} from './heic.js'
import {recordExport} from './counter.js'
import {makeHead, prepareHeads} from './blur.js'
const $ = selector => document.querySelector(selector)
const canvas = $('canvas')
const stage = $('#stage'), status = $('#status'), save = $('#save')
const view = $('#photoView'), edits = []
let shapes = []
let photo, detector, faces = [], busy = false
const counted = new Set()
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
        found.push({id:Symbol(),x,y,r,on:false})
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
    const [detection] = await Promise.allSettled([detect(scale),prepareHeads()])
    faces = detection.value ?? []
    setDraw(!faces.length)
    if (!faces.length) status.textContent = 'No faces detected. Draw an area to blur.'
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
  updateExport(false)
  counted.clear()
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

// Face IDs survive undo snapshots. Drawn masks already have stable identities.
function activeBlurs() {
  return faces.filter(face=>face.on).map(face=>face.id).concat(shapes)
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
  const n = activeBlurs().length
  const label = shapes.length ? (n === 1 ? 'Area' : 'Areas') : (n === 1 ? 'Face' : 'Faces')
  $('#count').textContent = n+' '+label+' Blurred'
  updateExport(n>0)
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
}
function zoomAt(value,anchor) {
  const next = Math.max(1,Math.min(6,value))
  const rect = stage.getBoundingClientRect()
  const x = anchor.clientX-rect.left-rect.width/2
  const y = anchor.clientY-rect.top-rect.height/2
  setZoom(next,x+(panX-x)*next/zoom,y+(panY-y)*next/zoom)
}
stage.addEventListener('wheel',event=>{
  if (!event.deltaY || (zoom===1 && event.deltaY>0) || (zoom===6 && event.deltaY<0)) return
  event.preventDefault()
  const delta = event.deltaY*(event.deltaMode ? 16 : 1)
  zoomAt(zoom*Math.exp(-delta*(event.ctrlKey ? .01 : .002)),event)
},{passive:false})
stage.onkeydown = event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key==='0') return setZoom(1)
  if (['+','=','-'].includes(event.key)) {
    const factor = event.key==='-' ? .5 : Math.min(2,6/zoom)
    return setZoom(zoom*factor,panX*factor,panY*factor)
  }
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
    zoomAt(zoom*distance(event)/Math.max(1,distance(last)),other)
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
  faces.push({id:Symbol(),x:(event.clientX-rect.left)*photo.width/rect.width,y:(event.clientY-rect.top)*photo.height/rect.height,r:Math.min(photo.width,photo.height)*.105,on:true,manual:true})
  render()
}
$('#reset').onclick = reset
$('#all').onclick = () => { remember(); faces.forEach(f=>f.on=true); render() }
$('#clear').onclick = () => { remember(); shapes.length = 0; faces = faces.filter(f=>!f.manual); faces.forEach(f=>f.on=false); render() }

function countExport() {
  const before = counted.size
  for (const blur of activeBlurs()) counted.add(blur)
  if (counted.size>before) recordExport(counted.size-before,before===0)
}

function download(file) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  countExport()
}

async function createFile() {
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
  return new File([bytes],'photo.jpg',{type:'image/jpeg'})
}

let revision = 0, timer, prepared, rendering = Promise.resolve()
const label = $('#save span')
function showAction(share) {
  save.classList.toggle('sharing',share)
  label.textContent = share ? 'Save or Share' : 'Download'
}

// Prepare mobile exports before the tap so the OS sheet keeps user activation.
function updateExport(enabled) {
  const id = ++revision
  clearTimeout(timer)
  prepared = null
  const mobile = matchMedia('(pointer: coarse)').matches && navigator.share && navigator.canShare
  showAction(!!mobile)
  save.disabled = !enabled || !!mobile
  if (enabled && mobile) {
    // Keep only one full-size render in flight, even during rapid edits.
    timer = setTimeout(()=>{
      rendering = rendering.then(async ()=>{
        if (id!==revision) return
        label.textContent = 'Preparing Photo…'
        try {
          const file = await createFile()
          if (id!==revision) return
          prepared = file
          showAction(navigator.canShare({files:[file]}))
        } catch {
          if (id===revision) showAction(false)
        } finally {
          if (id===revision) save.disabled = false
        }
      })
    },180)
  }
}

save.onclick = async () => {
  const id = revision
  status.textContent = ''
  save.disabled = true
  const sharing = save.classList.contains('sharing')
  try {
    if (sharing) {
      await navigator.share({files:[prepared]})
      if (id===revision) countExport()
    } else {
      if (!prepared) label.textContent = 'Preparing Photo…'
      const file = prepared || await createFile()
      if (id===revision) download(file)
    }
  } catch (error) {
    if (id!==revision || error.name==='AbortError') return
    showAction(false)
    status.textContent = sharing ? 'Sharing unavailable. Download the photo instead.' : 'Couldn’t prepare the JPG. Try again.'
  } finally {
    if (id===revision) {
      if (!sharing) showAction(false)
      save.disabled = false
    }
  }
}
