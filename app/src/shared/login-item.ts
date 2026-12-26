// Whether macOS opens Winch at login. `approval`: Winch is on the list, but macOS does not open it until the person allows
// it in System Settings. `unavailable`: this build cannot be a login item.
export type LoginItem = 'on' | 'off' | 'approval' | 'unavailable'
