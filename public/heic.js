export function isHeic(file) {
  return /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
}

export function isSupportedSize(width,height) {
  return width*height <= 32e6 && Math.max(width,height) <= 16384
}

export async function openPhoto(file) {
  try {
    return await createImageBitmap(file)
  } catch (error) {
    if (!isHeic(file)) throw error
  }

  // A one-shot worker keeps HEVC decoding off the UI thread and releases its Wasm heap.
  const worker = new Worker('./heif-worker.js',{type:'module'})
  try {
    return await new Promise((resolve,reject) => {
      worker.onmessage = ({data}) => data ? resolve(data) : reject(new Error('Cannot decode HEIF'))
      worker.onerror = reject
      worker.postMessage(file)
    })
  } finally {
    worker.terminate()
  }
}
