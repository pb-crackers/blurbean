import libheif from './libheif-bundle.mjs'
import {isSupportedSize} from './heic.js'

self.onunhandledrejection = () => self.postMessage(null)
self.onmessage = async ({data:file}) => {
  const heif = await libheif()
  const images = new heif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()))
  const image = images.find(frame=>frame.is_primary())
  if (!image || !isSupportedSize(image.get_width(),image.get_height())) {
    self.postMessage(null)
    return
  }
  const pixels = new ImageData(image.get_width(),image.get_height())
  const result = await new Promise(resolve=>image.display(pixels,resolve))
  if (!result) return self.postMessage(null)
  const bitmap = await createImageBitmap(result)
  self.postMessage(bitmap,[bitmap])
}
