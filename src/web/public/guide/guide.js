// A "Copy" button for every block of commands. Without this file, the guide still works.
const SHOWN_MS = 2000

/** Opened as a file, the browser may refuse to copy. Then the text is selected, ready for Cmd+C. */
async function copy(code) {
  try {
    await navigator.clipboard.writeText(code.textContent)
    return 'Copied'
  } catch {
    getSelection().selectAllChildren(code)
    return 'Press ⌘C'
  }
}

for (const pre of document.querySelectorAll('pre')) {
  const box = document.createElement('div')
  box.className = 'command'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'copy'
  button.textContent = 'Copy'
  button.setAttribute('aria-live', 'polite')
  button.addEventListener('click', async () => {
    button.textContent = await copy(pre.querySelector('code'))
    setTimeout(() => { button.textContent = 'Copy' }, SHOWN_MS)
  })
  pre.replaceWith(box)
  box.append(pre, button)
}

// Opened as a file, there is no EverTower to go back to.
if (location.protocol === 'file:') {
  document.querySelector('.back').remove()
  document.querySelector('a.brand').removeAttribute('href')
}
