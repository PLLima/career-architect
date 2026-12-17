//! Native clipboard reads for pastes the webview cannot see.
//!
//! WebKitGTK (Linux) hands web content only the clipboard's text: a
//! screenshot taken with PrintScreen, or files copied in a file manager
//! without a text form, reach the paste event as an empty payload. The
//! Studio then asks the desktop app for the copied file paths (read back
//! through `read_local_attachment`, with its validation) or for the image.
//! WebView2 (Windows) and WKWebView (macOS) expose both to the page, so the
//! commands return nothing there.

/// Largest clipboard image accepted (a 4K screenshot is well below this).
pub const MAX_CLIPBOARD_IMAGE_BYTES: usize = 20 * 1024 * 1024;

/// Local paths from `file://` URIs; other schemes and remote hosts are skipped.
pub fn file_uris_to_paths<S: AsRef<str>>(uris: &[S]) -> Vec<String> {
    uris.iter()
        .filter_map(|uri| file_uri_to_path(uri.as_ref().trim()))
        .collect()
}

fn file_uri_to_path(uri: &str) -> Option<String> {
    let rest = uri.strip_prefix("file://")?;
    let path = rest.strip_prefix("localhost").unwrap_or(rest);
    if !path.starts_with('/') {
        return None;
    }
    let decoded = percent_decode(path)?;
    // file:///C:/Users/... -> C:/Users/...
    let bytes = decoded.as_bytes();
    if bytes.len() > 2 && bytes[0] == b'/' && bytes[1].is_ascii_alphabetic() && bytes[2] == b':' {
        return Some(decoded[1..].to_string());
    }
    Some(decoded)
}

fn percent_decode(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = raw.get(index + 1..index + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    let decoded = String::from_utf8(out).ok()?;
    (!decoded.contains('\0')).then_some(decoded)
}

/// Reject clipboard images over [`MAX_CLIPBOARD_IMAGE_BYTES`].
pub fn check_clipboard_image_size(len: usize) -> Result<(), String> {
    if len > MAX_CLIPBOARD_IMAGE_BYTES {
        return Err("The copied image is larger than the 20 MB paste limit".to_string());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
mod native {
    use gtk::gdk;

    fn clipboard() -> gtk::Clipboard {
        gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD)
    }

    pub fn copied_uris() -> Vec<String> {
        clipboard()
            .wait_for_uris()
            .iter()
            .map(|uri| uri.to_string())
            .collect()
    }

    pub fn image_png() -> Result<Vec<u8>, String> {
        match clipboard().wait_for_image() {
            Some(pixbuf) => pixbuf
                .save_to_bufferv("png", &[])
                .map_err(|err| format!("Could not encode the copied image: {err}")),
            None => Ok(Vec::new()),
        }
    }
}

#[cfg(not(target_os = "linux"))]
mod native {
    pub fn copied_uris() -> Vec<String> {
        Vec::new()
    }

    pub fn image_png() -> Result<Vec<u8>, String> {
        Ok(Vec::new())
    }
}

/// Paths of files copied in the system file manager (Linux only).
///
/// Synchronous on purpose: Tauri runs it on the main thread, which GTK's
/// clipboard requires.
#[tauri::command]
pub fn read_clipboard_file_paths() -> Vec<String> {
    file_uris_to_paths(&native::copied_uris())
}

/// The copied image as PNG bytes, or an empty response when there is none
/// (Linux only; runs on the main thread like [`read_clipboard_file_paths`]).
#[tauri::command]
pub fn read_clipboard_image() -> Result<tauri::ipc::Response, String> {
    let png = native::image_png()?;
    check_clipboard_image_size(png.len())?;
    Ok(tauri::ipc::Response::new(png))
}

#[cfg(test)]
mod tests {
    use super::{check_clipboard_image_size, file_uris_to_paths, MAX_CLIPBOARD_IMAGE_BYTES};

    #[test]
    fn converts_local_file_uris_and_skips_everything_else() {
        let uris = [
            "file:///home/ada/My%20CV.pdf",
            " file://localhost/tmp/shot.png\r",
            "file:///C:/Users/Ada/notes.md",
            "file:///home/ada/caf%C3%A9.txt",
            "file://server/share/report.pdf",
            "file://localhostile/x.png",
            "https://example.com/a.png",
            "file:///bad%zz.png",
            "file:///trunc%2",
            "file:///nul%00byte.png",
            "file:///latin%E9.txt",
            "relative/path.md",
        ];
        assert_eq!(
            file_uris_to_paths(&uris),
            vec![
                "/home/ada/My CV.pdf".to_string(),
                "/tmp/shot.png".to_string(),
                "C:/Users/Ada/notes.md".to_string(),
                "/home/ada/café.txt".to_string(),
            ]
        );
        assert!(file_uris_to_paths::<&str>(&[]).is_empty());
    }

    #[test]
    fn caps_clipboard_images() {
        assert!(check_clipboard_image_size(0).is_ok());
        assert!(check_clipboard_image_size(MAX_CLIPBOARD_IMAGE_BYTES).is_ok());
        assert!(check_clipboard_image_size(MAX_CLIPBOARD_IMAGE_BYTES + 1)
            .unwrap_err()
            .contains("20 MB"));
    }
}
