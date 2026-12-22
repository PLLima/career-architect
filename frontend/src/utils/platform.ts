/** Whether this is an Apple computer, where ⌘ and ⌥ replace Ctrl and Alt. */
export function isApplePlatform(platform = globalThis.navigator?.platform ?? ''): boolean {
  return /mac|iphone|ipad/i.test(platform);
}

/** The key shortcuts pair with Ctrl on this computer: ⌘ on an Apple one. */
export function commandKey(platform?: string): string {
  return isApplePlatform(platform) ? '⌘' : 'Ctrl';
}
