// Playwright runs this once, before it starts its workers. A fresh npm ci holds no Electron binary: the electron
// package downloads it the first time something asks for its path. Four workers asking at once unpack over each
// other, and the broken app they leave fails every later run too.
export default async function installElectron(): Promise<void> {
  await import('electron')
}
