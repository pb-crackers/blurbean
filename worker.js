import { DurableObject } from 'cloudflare:workers'

export class ExportCounter extends DurableObject {
  total(increment) {
    const kv = this.ctx.storage.kv
    const value = kv.get('exports') ?? 0
    if (!increment) return value
    kv.put('exports',value+1)
    return value+1
  }
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url)
    if (url.pathname !== '/api/exports' || url.search) return new Response(null,{status:404})
    const increment = request.method === 'POST'
    if (!increment && request.method !== 'GET') return new Response(null,{status:405})
    if (increment && (request.headers.get('origin') !== url.origin ||
        request.headers.get('x-blurbean') !== 'export' || (request.body && !(await request.body.getReader().read()).done))) {
      return new Response(null,{status:403})
    }
    const total = await env.COUNTER.getByName('global').total(increment)
    return Response.json({total},{headers:{'Cache-Control':'no-store'}})
  }
}
