const counter = document.querySelector('#total')
let last = -1

async function update(increment = 0, first = false) {
  if (!increment && (document.hidden || document.querySelector('#home').hidden)) return
  try {
    const response = await fetch('/api/blurs', {
      credentials:'omit', referrerPolicy:'origin', cache:'no-store',
      ...(increment && {method:'POST', headers:{'X-BlurBean':String(increment),'X-First-Export':first ? '1' : '0'}, keepalive:true})
    })
    if (!response.ok) return
    const {total,photos} = await response.json()
    if (!Number.isSafeInteger(total) || total <= last) return
    const number = counter.querySelector('strong')
    number.textContent = total.toLocaleString()
    counter.querySelector('span').textContent = total === 1 ? 'Bean Blurred' : 'Beans Blurred'
    const line = counter.querySelector('small')
    if (line && Number.isSafeInteger(photos)) {
      line.textContent = photos.toLocaleString() + (photos===1
        ? ' Private Memory Scrubbed of Its Location Data'
        : ' Private Memories Scrubbed of Their Location Data')
    }
    counter.hidden = false
    if (last >= 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      number.animate([{opacity:.3},{opacity:1}],{duration:500})
    }
    last = total
  } catch {
    // The counter must never block a download.
  }
}

export function recordExport(count,first) { update(count,first) }
update()
setInterval(update,15000)
document.addEventListener('visibilitychange',()=>update())
