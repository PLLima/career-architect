import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBackendProblem, hasSettingsFolder, openSettingsFolder, restartBackend } from './desktopSettings';

type TauriWindow = Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };

function mockTauriInvoke(impl: (cmd: string) => Promise<unknown>) {
  const invoke = vi.fn(impl);
  (window as TauriWindow).__TAURI_INTERNALS__ = { invoke };
  return invoke;
}

afterEach(() => {
  delete (window as TauriWindow).__TAURI_INTERNALS__;
});

describe('desktop settings', () => {
  it('has no settings folder in a browser tab', async () => {
    expect(hasSettingsFolder()).toBe(false);
    await expect(openSettingsFolder()).rejects.toThrow(/desktop app/);
    await expect(fetchBackendProblem()).resolves.toBeNull();
  });

  it('opens the settings folder through the desktop shell', async () => {
    const invoke = mockTauriInvoke(async () => undefined);
    expect(hasSettingsFolder()).toBe(true);
    await openSettingsFolder();
    expect(invoke).toHaveBeenCalledWith('open_settings_folder');
  });

  it("shows the shell's reason when the folder cannot be opened", async () => {
    mockTauriInvoke(async () => {
      throw 'The settings folder could not be opened. The README says where to find it.';
    });
    await expect(openSettingsFolder()).rejects.toThrow(/README says where/);
    mockTauriInvoke(async () => {
      throw { code: 1 };
    });
    await expect(openSettingsFolder()).rejects.toThrow('The settings folder could not be opened.');
  });

  it('reports why the background service is not running, when the shell knows', async () => {
    const invoke = mockTauriInvoke(async () => 'The background service stopped.');
    await expect(fetchBackendProblem()).resolves.toBe('The background service stopped.');
    expect(invoke).toHaveBeenCalledWith('backend_problem');

    mockTauriInvoke(async () => null);
    await expect(fetchBackendProblem()).resolves.toBeNull();

    // An older shell without the command answers with an error: nothing is known.
    mockTauriInvoke(async () => {
      throw new Error('unknown command');
    });
    await expect(fetchBackendProblem()).resolves.toBeNull();
  });

  it('asks the shell to start the background service again', async () => {
    await expect(restartBackend()).resolves.toBe(false);
    const invoke = mockTauriInvoke(async () => null);
    await expect(restartBackend()).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith('restart_backend');
    mockTauriInvoke(async () => {
      throw new Error('unknown command');
    });
    await expect(restartBackend()).resolves.toBe(false);
  });
});
