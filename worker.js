import { DurableObject } from 'cloudflare:workers'

export class ExportCounter extends DurableObject {
  total(increment) {
    const kv = this.ctx.storage.kv
    const value = kv.get('blurs') ?? 0
    if (!increment) return value
    kv.put('blurs',value+increment)
    return value+increment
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
    const total = await env.COUNTER.getByName('global').total(post ? Number(count) : 0)
    return Response.json({total},{headers:{'Cache-Control':'no-store'}})
  }
}
