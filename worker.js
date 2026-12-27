import { DurableObject } from 'cloudflare:workers'

export class ExportCounter extends DurableObject {
  total(increment,first) {
    const kv = this.ctx.storage.kv
    const total = (kv.get('blurs') ?? 0) + increment
    const photos = (kv.get('exports') ?? 0) + Number(first)
    if (increment) kv.put('blurs',total)
    if (first) kv.put('exports',photos)
    return {total,photos}
  }
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url)
    if (url.pathname !== '/api/blurs' || url.search) return new Response(null,{status:404})
    const post = request.method === 'POST'
    const count = request.headers.get('x-blurbean')
    if (!post && request.method !== 'GET') return new Response(null,{status:405})
    if (post && (request.headers.get('origin') !== url.origin ||
        !/^[1-9][0-9]{0,2}$/.test(count) || (request.body && !(await request.body.getReader().read()).done))) {
      return new Response(null,{status:403})
    }
    const first = post && request.headers.get('x-first-export') === '1'
    const totals = await env.COUNTER.getByName('global').total(post ? Number(count) : 0,first)
    return Response.json(totals,{headers:{'Cache-Control':'no-store'}})
  }
}
