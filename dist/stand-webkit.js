import {Matrix4} from './vendor/three.js'

// WebKit can report the correct bounds for a nested CSS3D camera while
// painting neither its video nor its background. Project the same physical
// aperture as a single homography with m44 = 1 and a 2D camera offset.
export function webkitScreen(element,cameraNode,aperture){
  const ua=globalThis.navigator?.userAgent||''
  if(!/AppleWebKit\//.test(ua)||/(?:Chrome|Chromium|Edg|OPR|SamsungBrowser)\//.test(ua))return null
  const w=parseFloat(element.style.width),h=parseFloat(element.style.height)
  const local=new Matrix4().set(
    1/w,0,0,-.5,
    0,-1/h,0,.5,
    0,0,1,0,
    0,0,0,1
  )
  const matrix=new Matrix4(),shift=new Matrix4()
  const values=[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]
  cameraNode.style.transformStyle='flat'
  cameraNode.style.transform='none'
  element.style.left=element.style.top='0'
  let last='',origin='',offset=''
  return (view,width,height)=>{
    // gl.render has already updated the camera and world matrices.
    matrix.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse)
      .multiply(aperture.matrixWorld)
    const e=matrix.elements
    const centerX=e[12],centerY=e[13],centerW=e[15]
    matrix.multiply(local)
    // WebKit's software snapshot path can paint the affine numerator only.
    // Centre its origin inside the aperture and use the nearest corner's
    // depth as divisor. W >= 1 throughout the panel, so the affine fallback
    // covers all four corners. Normal compositing keeps the exact projection.
    let x=e[3]<0?w:0,y=e[7]<0?h:0
    const crossing=e[15]+e[3]*x+e[7]*y<view.near
    // Walking across the plane can put the closest corner behind the eye.
    if(crossing){x=w-x;y=h-y}
    const sx=width/2,sy=height/2
    const cx=crossing?0:sx*(1+centerX/centerW)
    const cy=crossing?0:sy*(1-centerY/centerW)
    const translate='translate('+cx+'px,'+cy+'px)'
    if(offset!==translate)cameraNode.style.transform=offset=translate
    if(x||y)matrix.multiply(shift.makeTranslation(x,y,0))
    const anchor=x+'px '+y+'px'
    if(origin!==anchor)element.style.transformOrigin=origin=anchor
    let transform='translate(-200%,-200%)'
    if(e[15]>0&&width>0&&height>0){
      const inv=1/e[15]
      for(const i of [0,4,12]){
        values[i]=(sx*e[i]+(sx-x-cx)*e[i+3])*inv
        values[i+1]=(-sy*e[i+1]+(sy-y-cy)*e[i+3])*inv
      }
      values[3]=e[3]*inv
      values[7]=e[7]*inv
      transform='matrix3d('+values.join(',')+')'
    }
    if(last!==transform)element.style.transform=last=transform
  }
}
