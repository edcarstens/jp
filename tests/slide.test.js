import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createDefaultHumanoid } from '../src/avatar/avatar-definition.js'
import { createPlaygroundSlide, SLIDE_PLATFORM_HEIGHT } from '../src/scene/playground-slide.js'

test('connects the slide surface to the platform and places the juggler on it', () => {
  const slide = createPlaygroundSlide()
  slide.updateMatrixWorld(true)
  const platform = slide.getObjectByName('slide-platform')
  const chute = slide.getObjectByName('slide-chute')
  const platformTop = new THREE.Box3().setFromObject(platform).max.y
  const { height, depth } = chute.geometry.parameters
  const top = chute.localToWorld(new THREE.Vector3(0, height / 2, -depth / 2))
  const bottom = chute.localToWorld(new THREE.Vector3(0, height / 2, depth / 2))
  assert.ok(Math.abs(platformTop - top.y) < 1e-6)
  assert.ok(Math.abs(top.z - 0.7) < 1e-12)
  assert.ok(bottom.y > 0 && bottom.y < 0.2)

  const juggler = createDefaultHumanoid()
  juggler.root.position.y = SLIDE_PLATFORM_HEIGHT + 0.04
  juggler.root.updateMatrixWorld(true)
  for (const side of ['left', 'right']) {
    const foot = juggler.bones[`${side}Foot`].getWorldPosition(new THREE.Vector3())
    assert.ok(Math.abs(foot.y - 0.06 - platformTop) < 1e-6)
  }
})
