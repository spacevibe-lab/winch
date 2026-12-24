// Loaded into Electron before the app when a test starts it (`-r`, launch.ts), never by the app itself. A crash of a test
// app is written into its own synthetic home, where `FixtureHome.remove` finds it, and is not handed to macOS, which would
// put its "quit unexpectedly" window on the screen of the person at this Mac. Nothing is uploaded (S-R5).
const { app, crashReporter } = require('electron')

app.setPath('userData', process.env.WINCH_USER_DATA) // the reporter fixes its folder here, before the app's own setPath
crashReporter.start({ uploadToServer: false, ignoreSystemCrashHandler: true })
