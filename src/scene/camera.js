export function setDefaultCameraView(camera, target, center, spread, singleJuggler) {
  target.set(center.x, center.y + 3.5, center.z)
  if (singleJuggler) {
    camera.position.set(center.x - 3.375, center.y + 4.2, center.z + 13.5)
    return
  }

  const verticalHalfFov = camera.fov * Math.PI / 360
  const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect)
  const distance = Math.max(13.5, (spread + 1.5) / Math.tan(horizontalHalfFov) * 1.12)
  camera.position.set(center.x, center.y + 4.2, center.z + distance)
}
