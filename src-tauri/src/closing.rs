//! Closing the window while the page still works: the page is asked first.
//!
//! The page tells the shell whether work is under way ([`set_unfinished_work`]). When
//! the window is asked to close meanwhile, it stays open and the page shows what is
//! running. A page that does not answer, because it hangs or crashed, never keeps the
//! window open.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{Emitter, Manager, Runtime, State, Window, WindowEvent};

/// The event that asks the page (`frontend/src/utils/windowClosing.ts`).
pub const CLOSE_REQUESTED_EVENT: &str = "close-requested";
/// How long the page may take to show the question.
const ANSWER_LIMIT: Duration = Duration::from_secs(3);

/// What the page last said about its work.
#[derive(Default)]
pub struct Closing {
    unfinished: AtomicBool,
    shown: AtomicBool,
}

impl Closing {
    /// A request to close the window. Returns whether the page must be asked first.
    fn ask_first(&self) -> bool {
        self.shown.store(false, Ordering::SeqCst);
        self.unfinished.load(Ordering::SeqCst)
    }

    fn is_shown(&self) -> bool {
        self.shown.load(Ordering::SeqCst)
    }
}

/// Tells the shell whether closing now would interrupt something.
#[tauri::command]
pub fn set_unfinished_work(closing: State<'_, Closing>, unfinished: bool) {
    closing.unfinished.store(unfinished, Ordering::SeqCst);
}

/// The page shows the question, so the window waits for the answer.
#[tauri::command]
pub fn close_question_shown(closing: State<'_, Closing>) {
    closing.shown.store(true, Ordering::SeqCst);
}

/// The answer was to close. What is being saved is still finished (`BackendProcess::stop`).
#[tauri::command]
pub fn close_window<R: Runtime>(window: Window<R>) -> Result<(), String> {
    window
        .destroy()
        .map_err(|err| format!("Failed to close the window: {err}"))
}

/// Keep the window open for the question when work is under way.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if !window.state::<Closing>().ask_first() || window.emit(CLOSE_REQUESTED_EVENT, ()).is_err() {
        return;
    }
    api.prevent_close();
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(ANSWER_LIMIT);
        if !window.state::<Closing>().is_shown() {
            let _ = window.destroy();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_is_asked_only_while_it_works() {
        let closing = Closing::default();
        assert!(!closing.ask_first());
        closing.unfinished.store(true, Ordering::SeqCst);
        assert!(closing.ask_first());
        closing.unfinished.store(false, Ordering::SeqCst);
        assert!(!closing.ask_first());
    }

    #[test]
    fn every_request_to_close_needs_its_own_answer() {
        let closing = Closing::default();
        closing.unfinished.store(true, Ordering::SeqCst);
        closing.shown.store(true, Ordering::SeqCst);
        assert!(closing.ask_first());
        assert!(!closing.is_shown(), "an old answer must not count");
    }

    #[test]
    fn the_page_listens_to_the_same_event() {
        let page = include_str!("../../frontend/src/utils/windowClosing.ts");
        assert!(page.contains(&format!("'{CLOSE_REQUESTED_EVENT}'")));
    }
}
