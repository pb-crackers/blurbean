const counter = document.querySelector('#total')
let last = -1

async function update(increment = 0) {
  if (!increment && (document.hidden || document.querySelector('#home').hidden)) return
  try {
    const response = await fetch('/api/blurs', {
      credentials:'omit', referrerPolicy:'origin', cache:'no-store',
      ...(increment && {method:'POST', headers:{'X-BlurBean':String(increment)}, keepalive:true})
    })
    if (!response.ok) return
    const {total} = await response.json()
    if (!Number.isSafeInteger(total) || total <= last) return
    const number = counter.querySelector('strong')
    number.textContent = total.toLocaleString()
    counter.querySelector('span').textContent = total === 1 ? 'Bean Blurred' : 'Beans Blurred'
    counter.hidden = false
    if (last >= 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      number.animate([{opacity:.3},{opacity:1}],{duration:500})
    }
    last = total
  } catch {
    // The counter must never block a download.
  }
}

export function recordExport(count) { update(count) }
update()
setInterval(update,15000)
document.addEventListener('visibilitychange',()=>update())
