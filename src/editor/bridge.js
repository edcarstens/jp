// Talks between a page that wants juggler positions and the editor it opens.
export const POSITIONS_MESSAGE = 'jp-juggler-positions'

export function openEditor(params, onPositions) {
  const url = new URL('editor.html', location.href)
  url.search = new URLSearchParams(params).toString()
  url.searchParams.set('return_origin', location.origin)
  const editor = window.open(url, 'jp-juggler-editor')
  if (!editor) return false
  window.onmessage = event => {
    if (event.source !== editor || event.origin !== location.origin ||
        event.data?.type !== POSITIONS_MESSAGE) return
    onPositions(event.data.juggler_positions)
  }
  return true
}
