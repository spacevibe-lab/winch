// Loaded into Electron before the app when a test starts it (`-r`, launch.ts), never by the app itself. A crash of a test
// app is written into its own synthetic home, where `FixtureHome.remove` finds it, and is not handed to macOS, which would
// put its "quit unexpectedly" window on the screen of the person at this Mac. Nothing is uploaded (S-R5).
const { app, crashReporter } = require('electron')

app.setPath('userData', process.env.WINCH_USER_DATA) // the reporter fixes its folder here, before the app's own setPath
crashReporter.start({ uploadToServer: false, ignoreSystemCrashHandler: true })

// The app does not show its window under a test (WINCH_HEADLESS). Linux then draws no frames, and only when it draws one
// does Chromium take the focus off a button that was turned off, so a test would see a focus no person ever has. The window
// is shown there, on the display the tests were given, and closed to that display's own pointer, which would move the
// hover away from where the test put it. macOS needs neither.
if (process.platform === 'linux') {
  app.on('browser-window-created', (_event, win) => {
    win.once('ready-to-show', () => {
      win.setIgnoreMouseEvents(true)
      win.showInactive()
    })
  })
}
