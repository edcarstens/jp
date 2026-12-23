import * as THREE from 'three'

export function createColorPalette(count, saturation, lightness) {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('Color count must be a non-negative integer')
  }
  if (
    !Number.isFinite(saturation) ||
    saturation < 0 ||
    saturation > 1 ||
    !Number.isFinite(lightness) ||
    lightness < 0 ||
    lightness > 1
  ) {
    throw new Error('Color saturation and lightness must be between 0 and 1')
  }

  return Array.from({ length: count }, (_, index) =>
    new THREE.Color().setHSL((index + 0.5) / count, saturation, lightness),
  )
}
