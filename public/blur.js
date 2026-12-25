import {ImageSegmenter, FilesetResolver} from './vision_bundle.mjs'

const N = 256
let segmenter

export async function prepareHeads() {
  segmenter ??= await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks('./wasm'), {
    baseOptions:{modelAssetPath:'./head.tflite'},
    outputCategoryMask:true, outputConfidenceMasks:false
  })
}

// Keep the connected head at the tap point, then fill holes such as glasses.
function flood(mask, start, from, to) {
  const queue = [start]
  mask[start] = to
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i]
    for (const q of [p-1,p+1,p-N,p+N]) {
      if (mask[q] === from) {
        mask[q] = to
        queue.push(q)
      }
    }
  }
}

function outline(labels, face, faces, side) {
  const mask = new Uint8Array(N*N)
  // The multiclass model labels hair as 1 and facial skin as 3.
  let skin = 0
  for (let y=1; y<N-1; y++) for (let x=1; x<N-1; x++) {
    const p = y*N+x, dx = x-N/2, dy = y-N/2
    const center = (dx/40)**2 + (dy/46)**2 < 1
    if (center && labels?.[p] === 3) skin++
    if (center) mask[p] = 1
    else if (labels?.[p] === 1 || labels?.[p] === 3) {
      const nearer = faces.some(other => other !== face && !other.manual &&
        (dx+(face.x-other.x)*N/side)**2 + (dy+(face.y-other.y)*N/side)**2 < dx*dx+dy*dy)
      if (!nearer) mask[p] = 1
    }
  }
  face.fallback = skin < 800
  if (face.fallback) {
    for (let p=0; p<mask.length; p++) {
      mask[p] = ((p%N-128)/57)**2 + ((Math.floor(p/N)-120)/72)**2 < 1
    }
  }
  flood(mask, N*N/2+N/2, 1, 2)
  for (let p=0; p<mask.length; p++) mask[p] = Number(mask[p] === 2)
  flood(mask, 0, 0, 2)

  return distances(mask)
}

function distances(mask) {
  // Distance from the silhouette lets the slider expand the edge without stretching it.
  const distance = Float32Array.from(mask, v => v === 2 ? N : 0)
  for (const direction of [1,-1]) {
    for (let i=0; i<distance.length; i++) {
      const p = direction === 1 ? i : distance.length-1-i
      const row = p-direction*N
      if (row<0 || row>=distance.length || p%N===0 || p%N===N-1) continue
      distance[p] = Math.min(distance[p], distance[p-direction]+1, distance[row]+1,
        distance[row-1]+Math.SQRT2, distance[row+1]+Math.SQRT2)
    }
  }
  return distance
}

export function makeHead(photo, face, faces) {
  const side = face.r*4
  const left = face.x-side/2, top = face.y-side/2
  const patch = document.createElement('canvas')
  patch.width = patch.height = N
  const c = patch.getContext('2d',{willReadFrequently:true})
  // WebKit can return an empty bitmap if the source crop extends beyond the photo.
  c.drawImage(photo,-left*N/side,-top*N/side,photo.width*N/side,photo.height*N/side)
  const source = c.getImageData(0,0,N,N).data
  let distance
  if (face.path) {
    c.save()
    c.clearRect(0,0,N,N)
    c.setTransform(N/side,0,0,N/side,-left*N/side,-top*N/side)
    c.fill(face.path)
    c.restore()
    const alpha = c.getImageData(0,0,N,N).data
    const mask = new Uint8Array(N*N)
    for (let i=0; i<mask.length; i++) mask[i] = alpha[i*4+3] ? 0 : 2
    if (!mask.includes(0)) return null
    distance = distances(mask)
  } else {
    let labels
    try {
      segmenter?.segment(patch, result => {
        labels = result.categoryMask.getAsUint8Array().slice()
      })
    } catch {
      // Keep manual masking available if the device loses its WebGL context.
    }
    distance = outline(labels,face,faces,side)
  }

  // Average 16×16 blocks first so even browsers with cheap scaling discard fine detail.
  const pixels = new Float32Array(16*16*4)
  for (let y=0; y<N; y++) for (let x=0; x<N; x++) {
    const src = 4*(y*N+x), dest = 4*((y>>4)*16+(x>>4))
    for (let k=0; k<3; k++) pixels[dest+k] += source[src+k]*source[src+3]
    pixels[dest+3] += source[src+3]
  }
  // Reconstruct a soft Gaussian field at quarter resolution, then interpolate.
  const soft = c.createImageData(64,64)
  for (let y=0; y<64; y++) for (let x=0; x<64; x++) {
    const u = (x+.5)/4-.5, v = (y+.5)/4-.5
    let r=0,g=0,b=0,total=0
    for (let j=Math.max(0,Math.floor(v)-3); j<=Math.min(15,Math.floor(v)+4); j++) {
      for (let i=Math.max(0,Math.floor(u)-3); i<=Math.min(15,Math.floor(u)+4); i++) {
        const k = 4*(j*16+i)
        const w = Math.exp(-((u-i)**2+(v-j)**2)/3.6)
        r+=w*pixels[k]; g+=w*pixels[k+1]; b+=w*pixels[k+2]; total+=w*pixels[k+3]
      }
    }
    const p = 4*(y*64+x)
    soft.data[p]=r/total
    soft.data[p+1]=g/total
    soft.data[p+2]=b/total
    soft.data[p+3]=255
  }
  c.putImageData(soft,0,0)
  c.drawImage(patch,0,0,64,64,0,0,N,N)
  const image = c.getImageData(0,0,N,N)
  return (ctx,size) => {
    for (let p=0; p<distance.length; p++) {
      const x = p%N, y = Math.floor(p/N)
      const edge = Math.min(x,y,N-1-x,N-1-y)
      const a = Math.max(0,Math.min(1,(8+48*(size-1)-distance[p])/7,edge/8))
      image.data[4*p+3] = 255*a*a*(3-2*a)
    }
    c.putImageData(image,0,0)
    ctx.drawImage(patch,left,top,side,side)
  }
}
