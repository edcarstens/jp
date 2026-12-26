import * as THREE from 'three'

export const SLIDE_PLATFORM_HEIGHT = 2

export function createPlaygroundSlide() {
  const slide = new THREE.Group()
  const frame = new THREE.MeshStandardMaterial({ color: 0x345fa0, roughness: 0.65 })
  const deck = new THREE.MeshStandardMaterial({ color: 0x997047, roughness: 0.8 })
  const chuteMaterial = new THREE.MeshStandardMaterial({ color: 0xe9a52a, roughness: 0.42 })
  const railMaterial = new THREE.MeshStandardMaterial({ color: 0xc65337, roughness: 0.6 })

  function box(width, height, depth, material, position) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
    mesh.position.copy(position)
    mesh.castShadow = true
    mesh.receiveShadow = true
    slide.add(mesh)
    return mesh
  }

  const platform = box(1.8, 0.2, 1.4, deck, new THREE.Vector3(0, SLIDE_PLATFORM_HEIGHT - 0.1, 0))
  platform.name = 'slide-platform'
  for (const x of [-0.8, 0.8]) {
    for (const z of [-0.6, 0.6]) {
      box(0.16, SLIDE_PLATFORM_HEIGHT, 0.16, frame, new THREE.Vector3(x, SLIDE_PLATFORM_HEIGHT / 2, z))
    }
  }

  const startZ = 0.7
  const endZ = 4.7
  const bottomY = 0.12
  const rise = SLIDE_PLATFORM_HEIGHT - bottomY
  const length = Math.hypot(endZ - startZ, rise)
  const angle = Math.atan2(rise, endZ - startZ)
  const normal = new THREE.Vector3(0, Math.cos(angle), Math.sin(angle))
  const center = new THREE.Vector3(0, (SLIDE_PLATFORM_HEIGHT + bottomY) / 2, (startZ + endZ) / 2)
  const chute = box(1.2, 0.1, length, chuteMaterial, center.clone().addScaledVector(normal, -0.05))
  chute.name = 'slide-chute'
  chute.rotation.x = angle
  for (const x of [-0.65, 0.65]) {
    const rail = box(0.14, 0.25, length, railMaterial, center.clone().addScaledVector(normal, 0.125))
    rail.position.x = x
    rail.rotation.x = angle
  }

  function beam(start, end, radius, material) {
    const direction = end.clone().sub(start)
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 12), material)
    mesh.position.copy(start).add(end).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
    mesh.castShadow = true
    slide.add(mesh)
  }

  for (const x of [-0.5, 0.5]) {
    beam(new THREE.Vector3(x, 0, -1.6), new THREE.Vector3(x, SLIDE_PLATFORM_HEIGHT, -0.7), 0.06, frame)
  }
  for (let step = 1; step <= 5; step++) {
    const fraction = step / 6
    const y = SLIDE_PLATFORM_HEIGHT * fraction
    const z = THREE.MathUtils.lerp(-1.6, -0.7, fraction)
    beam(new THREE.Vector3(-0.5, y, z), new THREE.Vector3(0.5, y, z), 0.045, railMaterial)
  }
  return slide
}
