//! Keeps the configured minimum window size enforced on Windows during
//! programmatic resizes (`SetWindowPos`, `MoveWindow`, tiling tools).
//!
//! `tao` handles `WM_WINDOWPOSCHANGING` and returns `0` without calling
//! `DefWindowProcW`, which suppresses Windows' automatic `WM_GETMINMAXINFO`
//! size clamping. Calling `DefWindowProcW` after `tao` lets Windows enforce
//! `minWidth` and `minHeight` from `tauri.conf.json` for programmatic resizes
//! just as it already does when dragging the window border.

use tauri::{AppHandle, Runtime};

/// Win32 `SWP_NOSIZE` (`0x0001`): the call is not changing window dimensions.
pub const SWP_NOSIZE_BITS: u32 = 0x0001;
/// Win32 `SWP_HIDEWINDOW` (`0x0080`): the call is hiding the window.
pub const SWP_HIDEWINDOW_BITS: u32 = 0x0080;
/// Win32 `WS_THICKFRAME` (`0x0004_0000`): a resizable framed window (cleared in fullscreen).
pub const WS_THICKFRAME_BITS: u32 = 0x0004_0000;
/// Win32 `WS_MINIMIZE` (`0x2000_0000`): the window is currently minimized.
pub const WS_MINIMIZE_BITS: u32 = 0x2000_0000;

/// Whether a `WM_WINDOWPOSCHANGING` message should pass through `DefWindowProcW`
/// so Windows queries `WM_GETMINMAXINFO` and clamps the proposed dimensions.
pub const fn should_apply_min_max_info(swp_flags: u32, window_style: u32) -> bool {
    (swp_flags & (SWP_NOSIZE_BITS | SWP_HIDEWINDOW_BITS)) == 0
        && (window_style & WS_THICKFRAME_BITS) != 0
        && (window_style & WS_MINIMIZE_BITS) == 0
}

#[cfg(target_os = "windows")]
mod native {
    use super::should_apply_min_max_info;
    use tauri::{AppHandle, Manager, Runtime};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        DefWindowProcW, GetWindowLongW, GWL_STYLE, WINDOWPOS, WM_NCDESTROY, WM_WINDOWPOSCHANGING,
    };

    // Distinct from wry's `PARENT_SUBCLASS_ID` (`WM_USER + 0x64`).
    const SUBCLASS_ID: usize = 0xCA01;

    unsafe extern "system" fn enforce_size_constraints_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        uidsubclass: usize,
        _dwrefdata: usize,
    ) -> LRESULT {
        if msg == WM_NCDESTROY {
            let _ = unsafe {
                RemoveWindowSubclass(hwnd, Some(enforce_size_constraints_proc), uidsubclass)
            };
            return unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) };
        }

        let result = unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) };
        if msg == WM_WINDOWPOSCHANGING && lparam.0 != 0 {
            let flags = unsafe { (*(lparam.0 as *const WINDOWPOS)).flags.0 };
            let style = unsafe { GetWindowLongW(hwnd, GWL_STYLE) as u32 };
            if should_apply_min_max_info(flags, style) {
                return unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) };
            }
        }
        result
    }

    pub fn enforce_min_size<R: Runtime>(app: &AppHandle<R>) {
        if let Some(window) = app.get_webview_window("main") {
            if let Ok(hwnd) = window.hwnd() {
                let _ = unsafe {
                    SetWindowSubclass(hwnd, Some(enforce_size_constraints_proc), SUBCLASS_ID, 0)
                };
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod native {
    use tauri::{AppHandle, Runtime};

    pub fn enforce_min_size<R: Runtime>(_app: &AppHandle<R>) {}
}

/// Ensure programmatic resizes respect the configured minimum window size on Windows.
pub fn enforce_min_size<R: Runtime>(app: &AppHandle<R>) {
    native::enforce_min_size(app);
}

#[cfg(test)]
mod tests {
    use super::{
        should_apply_min_max_info, SWP_HIDEWINDOW_BITS, SWP_NOSIZE_BITS, WS_MINIMIZE_BITS,
        WS_THICKFRAME_BITS,
    };

    #[test]
    fn enforces_bounds_for_normal_resizable_windows() {
        let swp_no_zorder_no_activate = 0x0004 | 0x0010;
        let ws_overlapped_window = 0x00CF_0000;
        assert!(should_apply_min_max_info(
            swp_no_zorder_no_activate,
            ws_overlapped_window
        ));
        assert!(should_apply_min_max_info(0, WS_THICKFRAME_BITS));
    }

    #[test]
    fn skips_moves_hides_fullscreen_and_minimized_windows() {
        assert!(!should_apply_min_max_info(
            SWP_NOSIZE_BITS,
            WS_THICKFRAME_BITS
        ));
        assert!(!should_apply_min_max_info(
            SWP_HIDEWINDOW_BITS,
            WS_THICKFRAME_BITS
        ));
        assert!(!should_apply_min_max_info(0, 0));
        assert!(!should_apply_min_max_info(
            0,
            WS_THICKFRAME_BITS | WS_MINIMIZE_BITS
        ));
    }
}
