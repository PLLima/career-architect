use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::os::unix::process::CommandExt;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(unix)]
unsafe extern "C" {
    fn kill(pid: i32, sig: i32) -> i32;
}

#[cfg(unix)]
const SIGTERM: i32 = 15;
#[cfg(unix)]
const SIGKILL: i32 = 9;

pub const BACKEND_HOST: &str = "127.0.0.1";
pub const BACKEND_PORT: u16 = 8000;
const HEALTH_CONNECT_TIMEOUT: Duration = Duration::from_millis(250);

/// Locate the project root containing `src/api/app.py` by walking up from `start_dir`.
pub fn resolve_project_root(start_dir: &Path) -> Option<PathBuf> {
    let mut cursor = Some(start_dir);
    while let Some(dir) = cursor {
        if dir.join("src").join("api").join("app.py").is_file() {
            return Some(dir.to_path_buf());
        }
        cursor = dir.parent();
    }
    None
}

/// Prefer the repository's `.venv` Python interpreter (Unix or Windows), falling
/// back cleanly to the system Python binary on `PATH`.
pub fn resolve_python_executable(project_root: &Path) -> PathBuf {
    let unix_venv = project_root.join(".venv").join("bin").join("python");
    if unix_venv.is_file() {
        return unix_venv;
    }

    let windows_venv = project_root
        .join(".venv")
        .join("Scripts")
        .join("python.exe");
    if windows_venv.is_file() {
        return windows_venv;
    }

    if cfg!(target_os = "windows") {
        PathBuf::from("python")
    } else {
        PathBuf::from("python3")
    }
}

/// Arguments that run the backend of a checkout: the same program the installers
/// bundle, restarted in development builds when a Python file changes.
pub fn source_backend_args(reload: bool) -> Vec<&'static str> {
    let mut args = vec!["-m", "src.desktop_backend"];
    if reload {
        args.push("--reload");
    }
    args
}

/// Perform a short TCP reachability check to detect an already-running backend.
pub fn is_backend_reachable(addr: SocketAddr) -> bool {
    TcpStream::connect_timeout(&addr, HEALTH_CONNECT_TIMEOUT).is_ok()
}

/// Name of the backend program, and of its folder among the app's resources,
/// that the installers bundle (`scripts/build_desktop_backend.py`).
pub const BUNDLED_BACKEND_NAME: &str = "career-architect-backend";
/// Tells the backend which settings file to read (`src/config.py`).
pub const SETTINGS_FILE_ENV: &str = "CAREER_ARCHITECT_SETTINGS_FILE";
/// Tells the backend to stop once its standard input ends (`src/desktop_backend.py`).
/// The system closes our end of it even when the app is killed.
pub const STOP_WITH_APP_ENV: &str = "CAREER_ARCHITECT_STOP_WITH_APP";
/// How long the backend may take to finish what it is saving: a little longer than
/// `SAVE_LIMIT_SECONDS` in `src/desktop_backend.py`. Without a save it leaves at once.
const LEAVE_LIMIT: Duration = Duration::from_secs(75);
/// The settings file in the user's settings folder.
pub const SETTINGS_FILE_NAME: &str = ".env";
/// The commented template a new settings file starts from.
pub const SETTINGS_TEMPLATE: &str = include_str!("../../.env.example");

/// Where macOS keeps TeX and Homebrew tools. Apps opened from the Finder get a
/// short PATH without them, so the backend would not find `pdflatex`.
pub const MACOS_TOOL_DIRS: &[&str] =
    &["/Library/TeX/texbin", "/opt/homebrew/bin", "/usr/local/bin"];

/// What people read when the background service cannot run.
pub const BACKEND_MISSING: &str =
    "The background service is missing from this installation. Reinstall Career Architect.";
pub const SETTINGS_FOLDER_FAILED: &str = "Career Architect could not create its settings folder. Check that your user folder has free space and can be written to.";
pub const BACKEND_START_FAILED: &str =
    "The background service could not start. Restart Career Architect, and reinstall it if that does not help.";
pub const SETTINGS_FOLDER_UNOPENED: &str =
    "The settings folder could not be opened. The README says where to find it.";
pub const BACKEND_STOPPED: &str = "The background service stopped. Check the values in the settings file, save it, then restart Career Architect.";

/// Per-user folders of an installed copy: its settings, and its documents and cache.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppFolders {
    pub settings: PathBuf,
    pub data: PathBuf,
}

/// How the backend is started.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BackendLaunch {
    /// The program bundled among the app's resources (installed copies).
    Bundled(PathBuf),
    /// The Python sources of a checkout, run with its `.venv` (development).
    Source(PathBuf),
}

/// A failed start: a sentence for people and the details for the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartError {
    pub message: &'static str,
    pub detail: String,
}

impl StartError {
    fn new(message: &'static str, detail: impl Into<String>) -> Self {
        Self {
            message,
            detail: detail.into(),
        }
    }
}

/// The bundled backend program in its folder among the app's resources.
pub fn bundled_backend_path(resource_dir: &Path) -> Option<PathBuf> {
    let candidate = resource_dir.join(BUNDLED_BACKEND_NAME).join(format!(
        "{BUNDLED_BACKEND_NAME}{}",
        std::env::consts::EXE_SUFFIX
    ));
    candidate.is_file().then_some(candidate)
}

/// Pick how to start the backend. A development build prefers the checkout it
/// runs from, so Python edits apply; a release build prefers its bundled program.
pub fn choose_launch(
    cwd: Option<&Path>,
    exe_dir: Option<&Path>,
    resource_dir: Option<&Path>,
    prefer_source: bool,
) -> Option<BackendLaunch> {
    let source = cwd
        .and_then(resolve_project_root)
        .or_else(|| exe_dir.and_then(resolve_project_root))
        .map(BackendLaunch::Source);
    let bundled = resource_dir
        .and_then(bundled_backend_path)
        .map(BackendLaunch::Bundled);
    if prefer_source {
        source.or(bundled)
    } else {
        bundled.or(source)
    }
}

/// Create the settings folder and, on first run, a settings file from the
/// template that only the user can read. An existing file is never replaced,
/// and a link in its place is not followed.
pub fn ensure_settings_file(settings_dir: &Path) -> std::io::Result<PathBuf> {
    fs::create_dir_all(settings_dir)?;
    let file = settings_dir.join(SETTINGS_FILE_NAME);
    if fs::symlink_metadata(&file).is_ok() {
        return Ok(file);
    }
    // Written whole under another name first: an interruption never leaves half a
    // file, which later starts would keep.
    let draft = settings_dir.join(format!("{SETTINGS_FILE_NAME}.{}.part", std::process::id()));
    let _ = fs::remove_file(&draft);
    let written = write_private_file(&draft, SETTINGS_TEMPLATE.as_bytes())
        .and_then(|()| give_free_name(&draft, &file));
    let _ = fs::remove_file(&draft);
    written.map(|()| file)
}

/// Write a new file that only the user can read, and confirm it on the disk.
fn write_private_file(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut handle = options.open(path)?;
    handle.write_all(content)?;
    handle.sync_all()
}

/// Give a complete file its name, unless something already has it.
fn give_free_name(draft: &Path, file: &Path) -> std::io::Result<()> {
    match fs::hard_link(draft, file) {
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        // Some drives have no hard links.
        Err(_) if fs::symlink_metadata(file).is_err() => fs::rename(draft, file),
        other => other,
    }
}

/// The settings file of an installed copy, written from the template if it is
/// missing. It runs before the app looks for a backend that already answers, so
/// the file is there to fill in even when no backend is started. Failures are
/// left to the start itself, which reports them.
pub fn prepare_installed_settings(
    launch: Option<&BackendLaunch>,
    folders: Option<&AppFolders>,
) -> Option<PathBuf> {
    match (launch, folders) {
        (Some(BackendLaunch::Bundled(_)), Some(folders)) => {
            ensure_settings_file(&folders.settings).ok()
        }
        _ => None,
    }
}

/// `current` with each of `extra` appended unless it is already there.
pub fn with_extra_path_dirs(current: Option<OsString>, extra: &[&str]) -> Option<OsString> {
    let mut dirs: Vec<PathBuf> = current
        .as_deref()
        .map(|value| std::env::split_paths(value).collect())
        .unwrap_or_default();
    for dir in extra {
        let dir = PathBuf::from(dir);
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    std::env::join_paths(dirs).ok()
}

/// Build the command that starts the backend, with the folder it reads its
/// settings from.
fn backend_command(
    launch: &BackendLaunch,
    folders: Option<&AppFolders>,
) -> Result<(Command, PathBuf), StartError> {
    match launch {
        BackendLaunch::Source(project_root) => {
            let python_bin = resolve_python_executable(project_root);
            let mut command = Command::new(python_bin);
            command
                .args(source_backend_args(cfg!(debug_assertions)))
                .current_dir(project_root);
            Ok((command, project_root.clone()))
        }
        BackendLaunch::Bundled(program) => {
            let folders = folders.ok_or_else(|| {
                StartError::new(SETTINGS_FOLDER_FAILED, "No per-user folders were resolved")
            })?;
            let settings_file = ensure_settings_file(&folders.settings).map_err(|err| {
                StartError::new(
                    SETTINGS_FOLDER_FAILED,
                    format!("Settings file in {}: {err}", folders.settings.display()),
                )
            })?;
            fs::create_dir_all(&folders.data).map_err(|err| {
                StartError::new(
                    SETTINGS_FOLDER_FAILED,
                    format!("Data folder {}: {err}", folders.data.display()),
                )
            })?;
            let mut command = Command::new(program);
            command
                .env(SETTINGS_FILE_ENV, settings_file)
                // Documents and cached images are written relative to this folder.
                .current_dir(&folders.data);
            if cfg!(target_os = "macos") {
                if let Some(path) = with_extra_path_dirs(std::env::var_os("PATH"), MACOS_TOOL_DIRS)
                {
                    command.env("PATH", path);
                }
            }
            Ok((command, folders.settings.clone()))
        }
    }
}

/// Owns the backend process this app started, and what went wrong if it could not.
#[derive(Default)]
pub struct BackendProcess {
    child: Mutex<Option<Child>>,
    problem: Mutex<Option<&'static str>>,
    settings_dir: Mutex<Option<PathBuf>>,
}

impl BackendProcess {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start the backend if port 8000 is not already serving requests.
    /// Returns `Ok(true)` when a new process was started, or `Ok(false)` when
    /// an already-running backend is reused. A failure is kept for [`Self::problem`].
    pub fn start_if_needed(
        &self,
        folders: Option<&AppFolders>,
        resource_dir: Option<&Path>,
    ) -> Result<bool, StartError> {
        let result = self.start(folders, resource_dir);
        if let Ok(mut problem) = self.problem.lock() {
            *problem = result.as_ref().err().map(|err| err.message);
        }
        result
    }

    fn start(
        &self,
        folders: Option<&AppFolders>,
        resource_dir: Option<&Path>,
    ) -> Result<bool, StartError> {
        let addr: SocketAddr = format!("{BACKEND_HOST}:{BACKEND_PORT}")
            .parse()
            .map_err(|err| StartError::new(BACKEND_START_FAILED, format!("{err}")))?;
        let cwd = std::env::current_dir().ok();
        let exe = std::env::current_exe().ok();
        let launch = choose_launch(
            cwd.as_deref(),
            exe.as_deref().and_then(Path::parent),
            resource_dir,
            cfg!(debug_assertions),
        );
        prepare_installed_settings(launch.as_ref(), folders);
        if self.is_running() || is_backend_reachable(addr) {
            return Ok(false);
        }

        let launch = launch.ok_or_else(|| {
            StartError::new(BACKEND_MISSING, "No bundled backend or checkout found")
        })?;

        let (mut command, settings_dir) = backend_command(&launch, folders)?;
        command
            .env(STOP_WITH_APP_ENV, "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::inherit())
            .stderr(Stdio::inherit());

        #[cfg(unix)]
        {
            // Place the --reload watcher and its worker fork into a dedicated
            // process group so stop() terminates the entire tree without leaving
            // stale orphaned workers holding port 8000.
            command.process_group(0);
        }

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }

        let spawned = command.spawn().map_err(|err| {
            StartError::new(
                BACKEND_START_FAILED,
                format!("Failed to start the backend ({launch:?}): {err}"),
            )
        })?;

        if let Ok(mut dir) = self.settings_dir.lock() {
            *dir = Some(settings_dir);
        }
        let mut guard = self
            .child
            .lock()
            .map_err(|_| StartError::new(BACKEND_START_FAILED, "BackendProcess lock poisoned"))?;
        *guard = Some(spawned);
        Ok(true)
    }

    /// Whether the backend this app started still runs, answering already or not.
    /// One that has stopped is forgotten, so it is no longer reported as a problem.
    fn is_running(&self) -> bool {
        let Ok(mut guard) = self.child.lock() else {
            return false;
        };
        let runs = guard
            .as_mut()
            .is_some_and(|child| matches!(child.try_wait(), Ok(None)));
        if !runs {
            *guard = None;
        }
        runs
    }

    /// Why the background service is not running, in words for people: a
    /// failed start, or a process that has since stopped.
    pub fn problem(&self) -> Option<&'static str> {
        if let Some(message) = self.problem.lock().ok().and_then(|guard| *guard) {
            return Some(message);
        }
        let mut guard = self.child.lock().ok()?;
        let child = guard.as_mut()?;
        matches!(child.try_wait(), Ok(Some(_))).then_some(BACKEND_STOPPED)
    }

    /// The folder holding the settings file the started backend reads.
    pub fn settings_dir(&self) -> Option<PathBuf> {
        self.settings_dir
            .lock()
            .ok()
            .and_then(|guard| guard.clone())
    }

    /// Stop the backend if this app started it: let it finish what it is saving, then
    /// end whatever is left of it.
    pub fn stop(&self) {
        let child = self.child.lock().ok().and_then(|mut guard| guard.take());
        if let Some(mut child) = child {
            wait_until_it_leaves(&mut child, LEAVE_LIMIT);
            terminate_process_tree(&mut child);
        }
    }
}

/// Close the backend's standard input, which asks it to leave, and wait until it has.
fn wait_until_it_leaves(child: &mut Child, limit: Duration) {
    if child.stdin.take().is_none() {
        return;
    }
    let deadline = Instant::now() + limit;
    while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Terminate both the root process and any worker children (such as --reload forks).
fn terminate_process_tree(child: &mut Child) {
    #[cfg(unix)]
    {
        let pgid = child.id() as i32;
        if pgid > 0 {
            // SAFETY: Standard POSIX kill(-pgid, sig) targeting the dedicated
            // process group created via CommandExt::process_group(0).
            unsafe {
                kill(-pgid, SIGTERM);
            }
            let deadline = Instant::now() + Duration::from_millis(400);
            let mut root_exited = false;
            while Instant::now() < deadline {
                if !root_exited && matches!(child.try_wait(), Ok(Some(_))) {
                    root_exited = true;
                }
                let group_alive = unsafe { kill(-pgid, 0) } == 0;
                if root_exited && !group_alive {
                    return;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            unsafe {
                kill(-pgid, SIGKILL);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        let pid = child.id().to_string();
        let _ = Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    let _ = child.kill();
    let _ = child.wait();
}

impl Drop for BackendProcess {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::net::TcpListener;
    use std::sync::Mutex;
    use std::time::{SystemTime, UNIX_EPOCH};

    // Prevents fork()-before-exec() in subprocess tests from briefly holding a
    // CLOEXEC duplicate of an ephemeral TcpListener fd in parallel test threads.
    static SUBPROCESS_FD_LOCK: Mutex<()> = Mutex::new(());

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after epoch")
            .as_nanos();
        let path = std::env::temp_dir().join(format!("ai-resume-tauri-{label}-{nanos}"));
        fs::create_dir_all(&path).expect("create temp dir");
        path
    }

    #[test]
    fn resolves_project_root_from_nested_directories() {
        let root = make_temp_dir("root");
        let app_py = root.join("src").join("api").join("app.py");
        fs::create_dir_all(app_py.parent().expect("parent")).expect("create src/api");
        fs::write(&app_py, "# app").expect("write app.py");

        let nested = root.join("src-tauri").join("target").join("debug");
        fs::create_dir_all(&nested).expect("create nested");

        assert_eq!(resolve_project_root(&root), Some(root.clone()));
        assert_eq!(resolve_project_root(&nested), Some(root.clone()));

        let unrelated = make_temp_dir("unrelated");
        assert_eq!(resolve_project_root(&unrelated), None);

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&unrelated);
    }

    #[test]
    fn resolves_venv_python_when_present_and_falls_back_otherwise() {
        let root = make_temp_dir("venv");
        let fallback = resolve_python_executable(&root);
        if cfg!(target_os = "windows") {
            assert_eq!(fallback, PathBuf::from("python"));
        } else {
            assert_eq!(fallback, PathBuf::from("python3"));
        }

        let unix_python = root.join(".venv").join("bin").join("python");
        fs::create_dir_all(unix_python.parent().expect("parent")).expect("create .venv/bin");
        fs::write(&unix_python, "").expect("create fake python");
        assert_eq!(resolve_python_executable(&root), unix_python);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_checkout_runs_the_same_program_as_the_installers() {
        assert_eq!(source_backend_args(false), ["-m", "src.desktop_backend"]);
        assert_eq!(
            source_backend_args(true),
            ["-m", "src.desktop_backend", "--reload"]
        );
    }

    fn fake_bundled_backend(resource_dir: &Path) -> PathBuf {
        let folder = resource_dir.join(BUNDLED_BACKEND_NAME);
        fs::create_dir_all(&folder).expect("create backend folder");
        let program = folder.join(format!(
            "{BUNDLED_BACKEND_NAME}{}",
            std::env::consts::EXE_SUFFIX
        ));
        fs::write(&program, "").expect("write fake backend");
        program
    }

    fn fake_checkout(dir: &Path) {
        let app_py = dir.join("src").join("api").join("app.py");
        fs::create_dir_all(app_py.parent().expect("parent")).expect("create src/api");
        fs::write(&app_py, "# app").expect("write app.py");
    }

    #[test]
    fn finds_the_bundled_backend_among_the_resources() {
        let resource_dir = make_temp_dir("bundled");
        assert_eq!(bundled_backend_path(&resource_dir), None);
        let program = fake_bundled_backend(&resource_dir);
        assert_eq!(bundled_backend_path(&resource_dir), Some(program));
        let _ = fs::remove_dir_all(&resource_dir);
    }

    #[test]
    fn release_builds_prefer_the_bundled_backend_and_development_builds_the_checkout() {
        let checkout = make_temp_dir("checkout");
        fake_checkout(&checkout);
        let resources = make_temp_dir("installed");
        let program = fake_bundled_backend(&resources);

        let (cwd, res) = (Some(checkout.as_path()), Some(resources.as_path()));
        assert_eq!(
            choose_launch(cwd, None, res, false),
            Some(BackendLaunch::Bundled(program.clone()))
        );
        assert_eq!(
            choose_launch(cwd, None, res, true),
            Some(BackendLaunch::Source(checkout.clone()))
        );
        // Each falls back to the other, a binary built inside a checkout finds
        // it, and an app with neither cannot start.
        assert_eq!(
            choose_launch(None, None, res, true),
            Some(BackendLaunch::Bundled(program))
        );
        assert_eq!(
            choose_launch(None, Some(&checkout.join("src-tauri")), None, false),
            Some(BackendLaunch::Source(checkout.clone()))
        );
        let empty = make_temp_dir("empty");
        assert_eq!(
            choose_launch(Some(&empty), Some(&empty), Some(&empty), false),
            None
        );

        for dir in [checkout, resources, empty] {
            let _ = fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn writes_the_settings_template_once_and_never_replaces_the_file() {
        let root = make_temp_dir("settings");
        let settings_dir = root.join("nested").join("config");
        let file = ensure_settings_file(&settings_dir).expect("create settings file");
        assert_eq!(file, settings_dir.join(SETTINGS_FILE_NAME));
        assert_eq!(fs::read_to_string(&file).expect("read"), SETTINGS_TEMPLATE);
        assert!(SETTINGS_TEMPLATE.contains("MONGODB_URI="));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&file).expect("metadata").permissions().mode();
            assert_eq!(mode & 0o777, 0o600, "only the user may read the settings");
        }

        fs::write(&file, "MONGODB_URI=mine\n").expect("edit settings");
        ensure_settings_file(&settings_dir).expect("run again");
        assert_eq!(
            fs::read_to_string(&file).expect("read"),
            "MONGODB_URI=mine\n"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn an_installed_copy_writes_its_settings_even_when_it_starts_no_backend() {
        let root = make_temp_dir("settings-before-reuse");
        let program = fake_bundled_backend(&root);
        let folders = AppFolders {
            settings: root.join("config"),
            data: root.join("data"),
        };
        let checkout = BackendLaunch::Source(root.clone());
        assert_eq!(
            prepare_installed_settings(Some(&checkout), Some(&folders)),
            None
        );
        assert_eq!(prepare_installed_settings(None, Some(&folders)), None);
        assert!(
            !folders.settings.exists(),
            "a checkout reads its own settings"
        );

        let installed = BackendLaunch::Bundled(program);
        let file = folders.settings.join(SETTINGS_FILE_NAME);
        assert_eq!(
            prepare_installed_settings(Some(&installed), Some(&folders)),
            Some(file.clone())
        );
        assert_eq!(fs::read_to_string(&file).expect("read"), SETTINGS_TEMPLATE);
        assert_eq!(prepare_installed_settings(Some(&installed), None), None);

        fs::write(&file, "MONGODB_URI=mine\n").expect("edit settings");
        prepare_installed_settings(Some(&installed), Some(&folders));
        assert_eq!(
            fs::read_to_string(&file).expect("read"),
            "MONGODB_URI=mine\n"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_write_the_template_through_a_link() {
        let root = make_temp_dir("settings-link");
        let elsewhere = root.join("elsewhere.txt");
        fs::write(&elsewhere, "keep").expect("write target");
        std::os::unix::fs::symlink(&elsewhere, root.join(SETTINGS_FILE_NAME)).expect("link");
        ensure_settings_file(&root).expect("leave the link alone");
        assert_eq!(fs::read_to_string(&elsewhere).expect("read"), "keep");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn adds_missing_tool_folders_to_the_path_once() {
        let current = std::env::join_paths(["/usr/bin", "/opt/homebrew/bin"]).expect("join");
        let extended = with_extra_path_dirs(Some(current), MACOS_TOOL_DIRS).expect("valid path");
        let dirs: Vec<PathBuf> = std::env::split_paths(&extended).collect();
        let expected: Vec<PathBuf> = [
            "/usr/bin",
            "/opt/homebrew/bin",
            "/Library/TeX/texbin",
            "/usr/local/bin",
        ]
        .iter()
        .map(PathBuf::from)
        .collect();
        assert_eq!(dirs, expected);
        let from_nothing = with_extra_path_dirs(None, &["/usr/local/bin"]).expect("valid path");
        assert_eq!(from_nothing, OsString::from("/usr/local/bin"));
    }

    #[test]
    fn the_bundled_backend_reads_the_user_settings_and_writes_in_the_data_folder() {
        let root = make_temp_dir("bundled-command");
        let program = fake_bundled_backend(&root);
        let folders = AppFolders {
            settings: root.join("config"),
            data: root.join("data"),
        };
        let (command, settings_dir) =
            backend_command(&BackendLaunch::Bundled(program.clone()), Some(&folders))
                .expect("command");
        assert_eq!(settings_dir, folders.settings);
        assert_eq!(command.get_program(), program.as_os_str());
        assert_eq!(command.get_current_dir(), Some(folders.data.as_path()));
        assert!(folders.data.is_dir());
        let settings_file = folders.settings.join(SETTINGS_FILE_NAME);
        assert!(command.get_envs().any(
            |(key, value)| key == SETTINGS_FILE_ENV && value == Some(settings_file.as_os_str())
        ));
        assert!(command.get_args().next().is_none());

        let missing =
            backend_command(&BackendLaunch::Bundled(program), None).expect_err("needs folders");
        assert_eq!(missing.message, SETTINGS_FOLDER_FAILED);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_checkout_reads_its_own_settings() {
        let checkout = make_temp_dir("source-command");
        fake_checkout(&checkout);
        let (command, settings_dir) =
            backend_command(&BackendLaunch::Source(checkout.clone()), None).expect("command");
        assert_eq!(settings_dir, checkout);
        assert_eq!(command.get_current_dir(), Some(checkout.as_path()));
        assert!(command.get_envs().all(|(key, _)| key != SETTINGS_FILE_ENV));
        let _ = fs::remove_dir_all(&checkout);
    }

    #[test]
    fn an_unwritable_settings_folder_is_reported_in_plain_words() {
        let root = make_temp_dir("blocked");
        let program = fake_bundled_backend(&root);
        // A file where the folder should be cannot become a folder.
        let blocked = root.join("config");
        fs::write(&blocked, "").expect("block the folder");
        let folders = AppFolders {
            settings: blocked,
            data: root.join("data"),
        };
        let err = backend_command(&BackendLaunch::Bundled(program), Some(&folders))
            .expect_err("cannot create the settings folder");
        assert_eq!(err.message, SETTINGS_FOLDER_FAILED);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn reports_a_backend_that_stopped() {
        let _guard = SUBPROCESS_FD_LOCK.lock().expect("acquire test lock");
        let backend = BackendProcess::new();
        assert_eq!(backend.problem(), None);
        let mut child = Command::new("sh")
            .args(["-c", "exit 3"])
            .spawn()
            .expect("spawn");
        let _ = child.wait();
        *backend.child.lock().expect("lock") = Some(child);
        assert_eq!(backend.problem(), Some(BACKEND_STOPPED));
        assert!(!backend.is_running());
        assert_eq!(
            backend.problem(),
            None,
            "a new start replaces the old problem"
        );

        *backend.problem.lock().expect("lock") = Some(BACKEND_MISSING);
        assert_eq!(backend.problem(), Some(BACKEND_MISSING));
        assert_eq!(backend.settings_dir(), None);
    }

    #[test]
    fn a_settings_file_that_could_not_be_finished_is_not_left_behind() {
        let root = make_temp_dir("settings-draft");
        let leftover = root.join(format!("{SETTINGS_FILE_NAME}.{}.part", std::process::id()));
        fs::write(&leftover, "half").expect("leftover of an interrupted start");
        let file = ensure_settings_file(&root).expect("create settings file");
        assert_eq!(fs::read_to_string(&file).expect("read"), SETTINGS_TEMPLATE);
        assert_eq!(fs::read_dir(&root).expect("list").count(), 1);

        let draft = root.join("draft");
        fs::write(&draft, "mine").expect("draft");
        give_free_name(&draft, &file).expect("an existing file is kept");
        assert_eq!(fs::read_to_string(&file).expect("read"), SETTINGS_TEMPLATE);
        assert!(give_free_name(&root.join("missing"), &root.join("new")).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    /// A backend stand-in: `script` runs when its standard input ends.
    #[cfg(unix)]
    fn backend_that_leaves_with(script: &str) -> BackendProcess {
        let child = Command::new("sh")
            .args(["-c", &format!("cat > /dev/null; {script}")])
            .stdin(Stdio::piped())
            .process_group(0)
            .spawn()
            .expect("spawn");
        let backend = BackendProcess::new();
        *backend.child.lock().expect("lock") = Some(child);
        backend
    }

    #[cfg(unix)]
    #[test]
    fn stopping_waits_for_what_is_being_saved() {
        let _guard = SUBPROCESS_FD_LOCK.lock().expect("acquire test lock");
        let root = make_temp_dir("stop-after-save");
        let saved = root.join("saved");
        // Longer than the 400 ms a terminated process gets.
        let backend = backend_that_leaves_with(&format!("sleep 1; touch '{}'", saved.display()));
        assert!(backend.is_running());
        backend.stop();
        assert!(saved.is_file());
        assert!(!backend.is_running());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn a_backend_that_never_leaves_is_ended_after_the_limit() {
        let _guard = SUBPROCESS_FD_LOCK.lock().expect("acquire test lock");
        let backend = backend_that_leaves_with("sleep 30");
        let mut child = backend.child.lock().expect("lock").take().expect("child");
        let started = Instant::now();
        wait_until_it_leaves(&mut child, Duration::from_millis(100));
        terminate_process_tree(&mut child);
        assert!(started.elapsed() < Duration::from_secs(5));
        assert!(matches!(child.try_wait(), Ok(Some(_))));
    }

    #[test]
    fn messages_for_people_name_no_files_or_settings() {
        for message in [
            BACKEND_MISSING,
            SETTINGS_FOLDER_FAILED,
            BACKEND_START_FAILED,
            BACKEND_STOPPED,
            SETTINGS_FOLDER_UNOPENED,
        ] {
            assert!(!message.contains(".env"), "{message}");
            assert!(!message.contains('/'), "{message}");
            assert!(message.ends_with('.'), "{message}");
        }
    }

    #[test]
    fn detects_listening_and_closed_tcp_sockets() {
        let _guard = SUBPROCESS_FD_LOCK.lock().expect("acquire test lock");
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let addr = listener.local_addr().expect("local addr");
        assert!(is_backend_reachable(addr));
        drop(listener);
        assert!(!is_backend_reachable(addr));
    }

    #[cfg(unix)]
    #[test]
    fn terminates_entire_unix_process_group_including_grandchild_workers() {
        use std::io::{BufRead, Read};

        let _guard = SUBPROCESS_FD_LOCK.lock().expect("acquire test lock");

        // Background grandchild inherits stdout and holds it open for 30s unless
        // process-group termination kills the grandchild alongside the parent shell.
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "sleep 30 & echo ready; wait"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .process_group(0);

        let mut child = cmd.spawn().expect("spawn shell process group");
        let stdout = child.stdout.take().expect("capture stdout");
        let mut reader = std::io::BufReader::new(stdout);
        let mut line = String::new();
        reader.read_line(&mut line).expect("read ready marker");
        assert_eq!(line.trim(), "ready");

        terminate_process_tree(&mut child);

        // If the grandchild `sleep 30` were leaked, this read would block for 30s;
        // once terminated, the kernel immediately closes its stdout fd -> EOF (0 bytes).
        let started = Instant::now();
        let mut buf = [0u8; 8];
        let bytes = reader.read(&mut buf).expect("read EOF after tree kill");
        assert_eq!(bytes, 0);
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "Grandchild worker held stdout open after process-group stop"
        );
    }
}
