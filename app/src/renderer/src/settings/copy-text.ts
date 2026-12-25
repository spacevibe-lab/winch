// The window grants no permission, the clipboard's included, so the text goes out through the copy event of the click.
export function copyText(text: string): boolean {
  let done = false
  const onCopy = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text)
    event.preventDefault()
    event.stopImmediatePropagation()
    done = event.clipboardData !== null
  }
  document.addEventListener('copy', onCopy, true)
  try {
    return document.execCommand('copy') && done
  } finally {
    document.removeEventListener('copy', onCopy, true)
  }
}
