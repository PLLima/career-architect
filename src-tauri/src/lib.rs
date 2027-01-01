pub mod backend;
pub mod clipboard;
pub mod closing;
pub mod window_size;

use backend::{
    ensure_settings_file, AppFolders, BackendProcess, SETTINGS_FOLDER_FAILED,
    SETTINGS_FOLDER_UNOPENED,
};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::path::PathResolver;
use tauri::{AppHandle, Manager, RunEvent, Runtime, State};

/// Validate that a URL opened from the desktop Studio uses an allowed external scheme
/// (`https://`, `http://`, `mailto:`, or `tel:`) and contains no control characters.
pub fn validate_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Empty URL".to_string());
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return Err("URL contains invalid control or whitespace characters".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    let allowed = lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:");
    if !allowed {
        return Err("Unsupported URL scheme".to_string());
    }
    Ok(trimmed.to_string())
}

/// Sanitize a native OS dialog title so quotes/backslashes/control chars cannot break shell-free
/// dialog arguments or AppleScript/PowerShell string literals.
pub fn sanitize_dialog_title(raw: Option<&str>) -> String {
    let cleaned: String = raw
        .unwrap_or("")
        .chars()
        .filter(|ch| !ch.is_control() && !matches!(ch, '"' | '\'' | '`' | '\\' | '$'))
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Select folder to save PDFs".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

/// Validate that a user-selected local folder exists and is a directory on disk.
pub fn validate_local_folder_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Folder path is empty".to_string());
    }
    if trimmed.chars().any(char::is_control) {
        return Err("Folder path contains invalid control characters".to_string());
    }
    let candidate = Path::new(trimmed);
    if !candidate.is_dir() {
        return Err("Target path is not an existing directory".to_string());
    }
    candidate
        .canonicalize()
        .map_err(|err| format!("Failed to resolve directory path: {err}"))
}

/// Largest local attachment read from a pasted or dropped file path (mirrors the
/// sidecar's 10 MiB upload cap).
pub const MAX_LOCAL_ATTACHMENT_BYTES: u64 = 10 * 1024 * 1024;

/// File extensions Career Intake and the job sidebar accept as attachments: images,
/// PDFs, and the text/code types the sidecar decodes (`attached_files.py`).
pub const LOCAL_ATTACHMENT_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "pdf", "txt", "md", "markdown", "rst", "csv", "log", "json",
    "yaml", "yml", "toml", "xml", "html", "css", "tex", "py", "js", "jsx", "ts", "tsx", "java",
    "kt", "c", "h", "cpp", "cc", "hpp", "cs", "go", "rs", "rb", "php", "swift", "scala", "sh",
    "sql", "r", "lua", "dart", "vue", "svelte",
];

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn require_attachment_extension(path: &Path) -> Result<(), String> {
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if LOCAL_ATTACHMENT_EXTENSIONS.contains(&extension.as_str()) {
        return Ok(());
    }
    Err(format!(
        "Unsupported attachment type '.{extension}'. Use images, PDFs, text or code files."
    ))
}

/// Validate a file path pasted or dropped from a desktop file manager before reading it:
/// absolute (or `~/`-relative), free of control characters, with a supported attachment
/// extension, resolving to a non-empty regular file no larger than
/// [`MAX_LOCAL_ATTACHMENT_BYTES`].
pub fn validate_local_attachment_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("File path is empty".to_string());
    }
    if trimmed.chars().any(char::is_control) {
        return Err("File path contains invalid control characters".to_string());
    }
    let expanded = match trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        Some(rest) => home_dir()
            .ok_or_else(|| "Cannot resolve the home folder for '~'".to_string())?
            .join(rest),
        None => PathBuf::from(trimmed),
    };
    if !expanded.is_absolute() {
        return Err("File path must be absolute".to_string());
    }
    require_attachment_extension(&expanded)?;
    let resolved = expanded
        .canonicalize()
        .map_err(|err| format!("File not found: {err}"))?;
    // A link named "notes.md" must not read a file of another kind.
    require_attachment_extension(&resolved)?;
    let metadata =
        std::fs::metadata(&resolved).map_err(|err| format!("Cannot read file details: {err}"))?;
    if !metadata.is_file() {
        return Err("Path is not a regular file".to_string());
    }
    if metadata.len() == 0 {
        return Err("File is empty".to_string());
    }
    if metadata.len() > MAX_LOCAL_ATTACHMENT_BYTES {
        return Err("File exceeds the 10 MB attachment limit".to_string());
    }
    Ok(resolved)
}

/// Read a validated local attachment and return its raw bytes (an `ArrayBuffer`
/// on the JavaScript side), so pasted or dropped file paths become regular
/// in-memory files with previews.
#[tauri::command]
async fn read_local_attachment(path: String) -> Result<tauri::ipc::Response, String> {
    let safe_path = validate_local_attachment_path(&path)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(safe_path))
        .await
        .map_err(|err| format!("File reader worker failed: {err}"))?
        .map_err(|err| format!("Failed to read file: {err}"))?;
    if bytes.len() as u64 > MAX_LOCAL_ATTACHMENT_BYTES {
        return Err("File exceeds the 10 MB attachment limit".to_string());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_external_url(&url)?;

    #[cfg(target_os = "linux")]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(&safe_url);
        c
    };

    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(&safe_url);
        c
    };

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &safe_url]);
        c
    };

    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Failed to launch system URL handler: {err}"))
}

#[cfg(target_os = "linux")]
fn pick_folder_native(title: &str) -> Result<Option<String>, String> {
    match Command::new("zenity")
        .args(["--file-selection", "--directory", "--title", title])
        .stdin(Stdio::null())
        .output()
    {
        Ok(out) => {
            if out.status.success() {
                let selected = String::from_utf8_lossy(&out.stdout).trim().to_string();
                return Ok((!selected.is_empty()).then_some(selected));
            }
            return Ok(None);
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => return Err(format!("Failed to open zenity folder dialog: {err}")),
    }

    match Command::new("kdialog")
        .args(["--getexistingdirectory", ".", "--title", title])
        .stdin(Stdio::null())
        .output()
    {
        Ok(out) => {
            if out.status.success() {
                let selected = String::from_utf8_lossy(&out.stdout).trim().to_string();
                return Ok((!selected.is_empty()).then_some(selected));
            }
            Ok(None)
        }
        Err(err) => Err(format!(
            "No native Linux folder picker (zenity or kdialog) available: {err}"
        )),
    }
}

#[cfg(target_os = "macos")]
fn pick_folder_native(title: &str) -> Result<Option<String>, String> {
    let script = format!("POSIX path of (choose folder with prompt \"{title}\")");
    let out = Command::new("osascript")
        .args(["-e", &script])
        .stdin(Stdio::null())
        .output()
        .map_err(|err| format!("Failed to open macOS folder dialog: {err}"))?;
    if !out.status.success() {
        return Ok(None);
    }
    let selected = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok((!selected.is_empty()).then_some(selected))
}

#[cfg(target_os = "windows")]
fn pick_folder_native(title: &str) -> Result<Option<String>, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
         $dlg.Description = '{title}'; \
         $dlg.UseDescriptionForTitle = $true; \
         if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ \
             [Console]::Out.Write($dlg.SelectedPath) \
         }}"
    );
    let out = Command::new("powershell")
        .args(["-NoProfile", "-STA", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .output()
        .map_err(|err| format!("Failed to open Windows folder dialog: {err}"))?;
    if !out.status.success() {
        return Ok(None);
    }
    let selected = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok((!selected.is_empty()).then_some(selected))
}

#[tauri::command]
async fn pick_local_folder(title: Option<String>) -> Result<Option<String>, String> {
    let safe_title = sanitize_dialog_title(title.as_deref());
    tauri::async_runtime::spawn_blocking(move || pick_folder_native(&safe_title))
        .await
        .map_err(|err| format!("Folder dialog worker failed: {err}"))?
}

#[tauri::command]
fn open_local_folder(path: String) -> Result<(), String> {
    let safe_dir = validate_local_folder_path(&path)?;
    open_in_file_manager(&safe_dir).map_err(|err| format!("Failed to open local folder: {err}"))
}

/// Show `dir` in the system's file manager.
fn open_in_file_manager(dir: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "linux")]
    let mut cmd = Command::new("xdg-open");

    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");

    #[cfg(target_os = "windows")]
    let mut cmd = Command::new("explorer");

    cmd.arg(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
}

/// Why the background service is not running, in words for people, or nothing.
#[tauri::command]
fn backend_problem(backend: State<'_, BackendProcess>) -> Option<String> {
    backend.problem().map(str::to_string)
}

/// Show the folder of the settings file the background service reads. When no
/// started service names one, that is the installed app's settings folder,
/// which gets the template if it has no settings file yet.
#[tauri::command]
fn open_settings_folder<R: Runtime>(
    app: AppHandle<R>,
    backend: State<'_, BackendProcess>,
) -> Result<(), String> {
    let folder = match backend.settings_dir() {
        Some(dir) => dir,
        None => {
            let dir = app
                .path()
                .app_config_dir()
                .map_err(|_| SETTINGS_FOLDER_FAILED.to_string())?;
            ensure_settings_file(&dir).map_err(|_| SETTINGS_FOLDER_FAILED.to_string())?;
            dir
        }
    };
    open_in_file_manager(&folder).map_err(|_| SETTINGS_FOLDER_UNOPENED.to_string())
}

/// The installed app's settings folder and its folder for documents and cached
/// images, in each system's usual place for them.
fn app_folders<R: Runtime>(paths: &PathResolver<R>) -> Option<AppFolders> {
    Some(AppFolders {
        settings: paths.app_config_dir().ok()?,
        data: paths.app_local_data_dir().ok()?,
    })
}

/// Start the background service unless it already runs. A failure is logged here and
/// kept for [`backend_problem`].
fn start_backend<R: Runtime>(app: &AppHandle<R>) {
    let folders = app_folders(app.path());
    let resource_dir = app.path().resource_dir().ok();
    let backend = app.state::<BackendProcess>();
    if let Err(err) = backend.start_if_needed(folders.as_ref(), resource_dir.as_deref()) {
        eprintln!("[career-architect] Warning: {}", err.detail);
    }
}

/// Start the background service again after it stopped: it crashed, or it belonged to
/// another window of the app that has been closed.
#[tauri::command]
async fn restart_backend(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || start_backend(&app))
        .await
        .map_err(|err| format!("Failed to restart the background service: {err}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(BackendProcess::new())
        .manage(closing::Closing::default())
        .on_window_event(closing::on_window_event)
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            pick_local_folder,
            open_local_folder,
            open_settings_folder,
            backend_problem,
            restart_backend,
            closing::set_unfinished_work,
            closing::close_question_shown,
            closing::close_window,
            read_local_attachment,
            clipboard::read_clipboard_file_paths,
            clipboard::read_clipboard_image
        ])
        .setup(|app| {
            window_size::enforce_min_size(app.handle());
            start_backend(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the Career Architect window");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            let backend = app_handle.state::<BackendProcess>();
            backend.stop();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{
        sanitize_dialog_title, validate_external_url, validate_local_attachment_path,
        validate_local_folder_path, MAX_LOCAL_ATTACHMENT_BYTES,
    };

    #[test]
    fn allows_safe_external_schemes_and_rejects_unsafe_inputs() {
        assert_eq!(
            validate_external_url("https://github.com/PLLima"),
            Ok("https://github.com/PLLima".to_string())
        );
        assert_eq!(
            validate_external_url("mailto:contact@pllima.com"),
            Ok("mailto:contact@pllima.com".to_string())
        );
        assert_eq!(
            validate_external_url("tel:+33102030405"),
            Ok("tel:+33102030405".to_string())
        );
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("https://example.com\nrm -rf").is_err());
        assert!(validate_external_url("   ").is_err());
    }

    #[test]
    fn sanitizes_dialog_titles_and_validates_existing_directories() {
        assert_eq!(
            sanitize_dialog_title(Some("Choose \"folder\" for $PDFs\n")),
            "Choose folder for PDFs"
        );
        assert_eq!(sanitize_dialog_title(None), "Select folder to save PDFs");

        let temp_dir = std::env::temp_dir();
        assert!(validate_local_folder_path(&temp_dir.to_string_lossy()).is_ok());
        assert!(validate_local_folder_path("").is_err());
        assert!(validate_local_folder_path("/path/does/not/exist/ai_resume").is_err());
        assert!(validate_local_folder_path("/tmp\nrm -rf").is_err());
    }

    #[test]
    fn validates_local_attachment_paths_before_reading() {
        let dir =
            std::env::temp_dir().join(format!("career-architect-attach-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let notes = dir.join("Notes.MD");
        std::fs::write(&notes, b"# Hackathon").unwrap();
        let empty = dir.join("empty.pdf");
        std::fs::write(&empty, b"").unwrap();
        let script = dir.join("setup.exe");
        std::fs::write(&script, b"MZ").unwrap();
        let code = dir.join("ranker.py");
        std::fs::write(&code, b"print(1)").unwrap();
        let big = dir.join("big.png");
        let file = std::fs::File::create(&big).unwrap();
        file.set_len(MAX_LOCAL_ATTACHMENT_BYTES + 1).unwrap();
        let folder = dir.join("folder.pdf");
        std::fs::create_dir_all(&folder).unwrap();

        let resolved = validate_local_attachment_path(&format!("  {}  ", notes.display()));
        assert_eq!(resolved, Ok(notes.canonicalize().unwrap()));
        assert!(validate_local_attachment_path("").is_err());
        assert!(validate_local_attachment_path("relative/notes.md").is_err());
        assert!(validate_local_attachment_path("/tmp/notes.md\nrm").is_err());
        assert!(validate_local_attachment_path(&script.display().to_string()).is_err());
        assert!(validate_local_attachment_path(&code.display().to_string()).is_ok());
        assert!(validate_local_attachment_path(&empty.display().to_string()).is_err());
        assert!(validate_local_attachment_path(&big.display().to_string()).is_err());
        assert!(validate_local_attachment_path(&folder.display().to_string()).is_err());
        assert!(
            validate_local_attachment_path(&dir.join("missing.txt").display().to_string()).is_err()
        );

        #[cfg(unix)]
        {
            let key = dir.join("id_key");
            std::fs::write(&key, b"private").unwrap();
            let disguised = dir.join("disguised.md");
            std::os::unix::fs::symlink(&key, &disguised).unwrap();
            assert!(validate_local_attachment_path(&disguised.display().to_string()).is_err());
            let link = dir.join("link.md");
            std::os::unix::fs::symlink(&notes, &link).unwrap();
            assert_eq!(
                validate_local_attachment_path(&link.display().to_string()),
                Ok(notes.canonicalize().unwrap())
            );
        }

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
