import { expect, it } from 'vitest';
import { commandKey, isApplePlatform } from './platform';

it('names the command key of each kind of computer', () => {
  expect(isApplePlatform('MacIntel')).toBe(true);
  expect(commandKey('MacIntel')).toBe('⌘');
  expect(commandKey('Linux x86_64')).toBe('Ctrl');
  expect(commandKey('Win32')).toBe('Ctrl');
});
