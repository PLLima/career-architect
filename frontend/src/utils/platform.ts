/** Whether this is an Apple computer, where ⌘ and ⌥ replace Ctrl and Alt. */
export function isApplePlatform(platform = globalThis.navigator?.platform ?? ''): boolean {
  return /mac|iphone|ipad/i.test(platform);
}
