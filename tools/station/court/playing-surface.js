import {WebGLRenderer} from './vendor/three.js'

// A renderer and its placeholder textures live exactly as long as the canvas.
// Ask the driver for a working context before Three installs input listeners.
// This leaves no subscriptions on a failed start, even after multiple retries.
const surfaces=new WeakMap()
export function playingSurface(canvas,{preserveDrawingBuffer=false}={}){
  const cached=surfaces.get(canvas)
  if(cached){
    if(cached.getContext().isContextLost())throw Error('WebGL 2 暂时不可用')
    return cached
  }
  const attributes={antialias:true,alpha:false,stencil:false,depth:true,preserveDrawingBuffer,
    powerPreference:preserveDrawingBuffer?'default':'high-performance'}
  const context=canvas.getContext('webgl2',attributes)
  if(!context||context.isContextLost())throw Error('请启用 WebGL 2 和硬件加速')
  const renderer=new WebGLRenderer({canvas,context,...attributes})
  surfaces.set(canvas,renderer)
  return renderer
}
