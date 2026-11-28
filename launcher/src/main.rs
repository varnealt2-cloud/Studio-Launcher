//! Studio Launcher - starts, opens and stops ComfyUI, Prompt Studio and Frame & Signal from one window.
//!
//!   "Studio Launcher.exe"                 the window (one copy only; a second start brings the first to the front)
//!   "Studio Launcher.exe" --open comfy    shortcut mode: starts the tool hidden, shows a small "Starting"
//!   "Studio Launcher.exe" --open studio   card, opens the browser when it is ready, then disappears
//!   "Studio Launcher.exe" --open frame
//!
//! Nothing here is tied to one PC. The tools are found relative to the folder this program sits in
//! (Setup.cmd puts them there), so the folder can be moved or copied anywhere:
//!
//!   runtime\node\node.exe          Node.js, for Frame & Signal, Prompt Studio and the MCP server
//!   frame-and-signal\app\         Frame & Signal
//!   prompt-studio\                Prompt Studio
//!   comfyui\                      ComfyUI as installed by Setup, unless comfyui-path.txt names another one
//!
//! Servers run with no console window; their output goes to %LOCALAPPDATA%\StudioLauncher\*.log.
//! Closing the launcher window stops every tool (a Windows job object also kills the ones it
//! started if the launcher is ended any other way).
#![windows_subsystem = "windows"]

use eframe::egui::{
    self, Align2, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Margin, Rect, Sense, Stroke,
    Vec2,
};
use std::{
    fs,
    io::{Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    os::windows::{io::AsRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, HWND},
    System::{
        JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
        Threading::{CreateMutexW, OpenMutexW},
    },
    UI::{
        Shell::ShellExecuteW,
        WindowsAndMessaging::{FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SwitchToThisWindow, SW_RESTORE, SW_SHOWNORMAL},
    },
};

// ------------------------------------------------------------------ what it launches

const TITLE: &str = "Studio Launcher";

struct Spec {
    key: &'static str,
    name: &'static str,
    port: u16,
    url: &'static str,
}

const N: usize = 3;
const SPECS: [Spec; N] = [
    Spec { key: "comfy", name: "ComfyUI", port: 8188, url: "http://127.0.0.1:8188/" },
    Spec { key: "studio", name: "Prompt Studio", port: 8189, url: "http://127.0.0.1:8189/" },
    // Frame & Signal picks a free port on every start (so 0 here) and writes it to session.json.
    Spec { key: "frame", name: "Frame & Signal", port: 0, url: "" },
];

fn local_appdata() -> PathBuf {
    std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir())
}

/// The folder this program sits in. Everything it starts is found from here.
fn root() -> PathBuf {
    std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_else(|| PathBuf::from("."))
}

/// The Node.js that Setup downloaded and checked.
fn node() -> Option<PathBuf> {
    let p = root().join(r"runtime\node\node.exe");
    p.exists().then_some(p)
}

/// Where ComfyUI lives: the user's own copy if they named one, otherwise the one Setup installed.
/// %LOCALAPPDATA%\StudioLauncher\comfyui-path.txt holds one line, the folder that contains main.py.
fn comfy_dir() -> PathBuf {
    if let Ok(text) = fs::read_to_string(local_appdata().join("StudioLauncher").join("comfyui-path.txt")) {
        // Notepad and PowerShell may put a byte-order mark in front of the text
        let named = PathBuf::from(text.trim_start_matches('\u{feff}').trim().trim_matches('"'));
        if named.join("main.py").exists() {
            return named;
        }
    }
    root().join("comfyui")
}

/// The Python that belongs to a ComfyUI folder: its own virtual environment, or the embedded
/// Python of the official portable build (which sits next to the ComfyUI folder).
fn comfy_python(dir: &Path) -> Option<PathBuf> {
    let mut places = vec![dir.join(r".venv\Scripts\python.exe"), dir.join(r"venv\Scripts\python.exe")];
    if let Some(up) = dir.parent() {
        places.push(up.join(r"python_embeded\python.exe"));
    }
    places.into_iter().find(|p| p.exists())
}

/// Frame & Signal keeps each Windows user's channels and sign-ins here (its own default).
fn frame_data() -> PathBuf {
    std::env::var_os("FRAME_SIGNAL_HOME").map(PathBuf::from).unwrap_or_else(|| local_appdata().join("Frame and Signal").join("data"))
}

const NEEDS_SETUP: &str = "Run Setup.cmd once to finish setting this up";

fn server_cmd(s: &Spec) -> Result<Command, String> {
    if s.key == "comfy" {
        let dir = comfy_dir();
        if !dir.join("main.py").exists() {
            return Err("ComfyUI is not set up yet. Run Setup.cmd and choose to install it".into());
        }
        let python = comfy_python(&dir).ok_or("No Python found for this ComfyUI. Run Setup.cmd again")?;
        let embedded = python.parent().is_some_and(|p| p.ends_with("python_embeded"));
        let mut c = Command::new(python);
        if embedded {
            c.arg("-s");
        }
        c.args(["main.py", "--listen", "127.0.0.1", "--port", "8188", "--disable-auto-launch"]).current_dir(&dir);
        // Setup leaves this note when the PC has no NVIDIA graphics card
        if dir.join("studio-cpu.txt").exists() {
            c.arg("--cpu");
        }
        c.env("PYTHONUNBUFFERED", "1").env("PYTHONIOENCODING", "utf-8").env("NO_COLOR", "1").env("TERM", "dumb");
        return Ok(c);
    }
    let node = node().ok_or(NEEDS_SETUP)?;
    let (folder, script, extra): (&str, &str, &[&str]) = if s.key == "frame" {
        // --background: no browser and nothing secret printed; the launcher opens the tab itself
        ("frame-and-signal", r"app\server.mjs", &["--background"])
    } else {
        ("prompt-studio", "helper.mjs", &[])
    };
    let dir = root().join(folder);
    if !dir.join(script).exists() {
        return Err(format!("{} is missing from this folder. Download Studio Launcher again", s.name));
    }
    let mut c = Command::new(node);
    c.arg(dir.join(script)).args(extra).current_dir(&dir);
    c.env_remove("NODE_OPTIONS").env_remove("NODE_PATH").env("NO_COLOR", "1");
    Ok(c)
}

// ------------------------------------------------------------------ Windows helpers

const NO_WINDOW: u32 = 0x0800_0000;
const NEW_GROUP: u32 = 0x0000_0200;
const BREAKAWAY: u32 = 0x0100_0000;
const SYNCHRONIZE: u32 = 0x0010_0000;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn log_path(key: &str) -> PathBuf {
    local_appdata().join("StudioLauncher").join(format!("{key}.log"))
}

/// Starts a server with no window. `detached` = keep running after this program ends.
fn spawn_server(s: &Spec, detached: bool) -> Result<Child, String> {
    let mut c = server_cmd(s)?;
    let log = log_path(s.key);
    let _ = fs::create_dir_all(log.parent().unwrap());
    let out = fs::File::create(&log).map_err(|e| format!("Cannot write the log: {e}"))?;
    let err = out.try_clone().map_err(|e| e.to_string())?;
    c.stdin(Stdio::null()).stdout(out).stderr(err);
    let flags = NO_WINDOW | NEW_GROUP;
    if detached {
        c.creation_flags(flags | BREAKAWAY);
        if let Ok(ch) = c.spawn() {
            return Ok(ch);
        }
        // not inside a job that allows breaking away: start it normally
        let out = fs::File::create(&log).map_err(|e| e.to_string())?;
        let err = out.try_clone().map_err(|e| e.to_string())?;
        c.stdout(out).stderr(err);
    }
    c.creation_flags(flags);
    c.spawn().map_err(|e| format!("Could not start {}: {e}", s.name))
}

fn port_open(port: u16) -> bool {
    TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(120)).is_ok()
}

/// Process ids listening on a local port (servers started outside the launcher, or left over).
fn pids_on_port(port: u16) -> Vec<u32> {
    let Ok(out) = Command::new("netstat").args(["-ano", "-p", "TCP"]).creation_flags(NO_WINDOW).output() else {
        return vec![];
    };
    let mut pids = vec![];
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        let t: Vec<&str> = line.split_whitespace().collect();
        if t.len() >= 5 && t[3] == "LISTENING" && t[1].ends_with(&format!(":{port}")) {
            if let Ok(pid) = t[4].parse::<u32>() {
                if pid != 0 && !pids.contains(&pid) {
                    pids.push(pid);
                }
            }
        }
    }
    pids
}

fn kill_tree(pid: u32) {
    let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &pid.to_string()]).creation_flags(NO_WINDOW).output();
}

// ------------------------------------------------------------------ Frame & Signal: its own port and a clean stop

/// What Frame & Signal wrote when it started: its port, a one-session secret and its process id.
struct Session {
    port: u16,
    secret: String,
    pid: u32,
}

fn frame_session() -> Option<Session> {
    let text = fs::read_to_string(frame_data().join("session.json")).ok()?;
    let field = |k: &str| -> Option<String> {
        let at = text.find(&format!("\"{k}\":"))? + k.len() + 3;
        let rest = text[at..].trim_start().trim_start_matches('"');
        let end = rest.find(|c: char| c == '"' || c == ',' || c == '}')?;
        Some(rest[..end].trim().to_string())
    };
    let secret = field("secret")?;
    if secret.is_empty() || !secret.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return None;
    }
    Some(Session { port: field("port")?.parse().ok()?, secret, pid: field("pid").and_then(|p| p.parse().ok()).unwrap_or(0) })
}

/// One small request to the app on this PC, proving who we are with the session secret.
fn frame_http(x: &Session, method: &str, path: &str) -> Option<String> {
    let mut c = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], x.port)), Duration::from_millis(150)).ok()?;
    let _ = c.set_read_timeout(Some(Duration::from_millis(1500)));
    let _ = c.set_write_timeout(Some(Duration::from_millis(1500)));
    write!(
        c,
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nx-frame-signal-session: {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        x.port, x.secret
    )
    .ok()?;
    let mut out = Vec::new();
    let _ = c.read_to_end(&mut out);
    Some(String::from_utf8_lossy(&out).into_owned())
}

/// The port Frame & Signal answers on, only if it really is Frame & Signal (it must know the secret).
fn frame_up() -> Option<u16> {
    let x = frame_session()?;
    let reply = frame_http(&x, "GET", "/health")?;
    (reply.starts_with("HTTP/1.1 200") && reply.contains("\"running\":true")).then_some(x.port)
}

/// The port a tool is answering on right now, if it is up.
fn live_port(s: &Spec) -> Option<u16> {
    if s.key == "frame" {
        frame_up()
    } else {
        port_open(s.port).then_some(s.port)
    }
}

/// Stops one tool. `own` is the process this launcher started, if any. Can take a couple of seconds.
fn stop_tool(s: &Spec, own: Option<u32>) {
    let mut pids: Vec<u32> = own.into_iter().collect();
    if s.key == "frame" {
        // Ask it to close itself, so it tidies up; only one that does not answer is ended the hard way.
        if frame_up().is_some() {
            if let Some(x) = frame_session() {
                let _ = frame_http(&x, "POST", "/stop");
                for _ in 0..25 {
                    if !port_open(x.port) {
                        break;
                    }
                    thread::sleep(Duration::from_millis(100));
                }
                if x.pid != 0 && frame_up().is_some() && !pids.contains(&x.pid) {
                    pids.push(x.pid);
                }
            }
        }
    } else {
        for p in pids_on_port(s.port) {
            if !pids.contains(&p) {
                pids.push(p);
            }
        }
    }
    for p in pids {
        kill_tree(p);
    }
}

/// The address to open in the browser. Frame & Signal needs its one-session launch link.
fn tool_url(s: &Spec) -> Option<String> {
    if s.key != "frame" {
        return Some(s.url.to_string());
    }
    let x = frame_session()?;
    Some(format!("http://127.0.0.1:{}/launch?k={}", x.port, x.secret))
}

fn shell_open(target: &str) {
    let (verb, t) = (wide("open"), wide(target));
    unsafe {
        ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), t.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
    }
}

// ------------------------------------------------------------------ browser: reuse an open tab

/// Tab titles each tool shows in the browser.
fn tab_matches(s: &Spec, name: &str) -> bool {
    let n = name.trim();
    match s.key {
        "comfy" => n == "ComfyUI" || n.ends_with("- ComfyUI"),
        // a live page is titled "<Page> · Frame & Signal"; a stopped one says "Frame & Signal (closed)"
        "frame" => n.ends_with("\u{00b7} Frame & Signal"),
        _ => n == "Prompt Studio" || n.starts_with("Prompt Studio "),
    }
}

fn bring_to_front(h: HWND) {
    unsafe {
        if IsIconic(h) != 0 {
            ShowWindow(h, SW_RESTORE);
        }
        if SetForegroundWindow(h) == 0 {
            SwitchToThisWindow(h, 1);
        }
    }
}

/// If a Firefox-family browser already has a tab of this tool, switch to it and bring
/// that window to the front. Reads the tab strip through Windows UI Automation.
fn focus_open_tab(s: &Spec) -> bool {
    use uiautomation::{patterns::UISelectionItemPattern, types::TreeScope, types::UIProperty, variants::Variant, UIAutomation};
    let run = || -> uiautomation::Result<bool> {
        let auto = UIAutomation::new()?;
        let root = auto.get_root_element()?;
        let win_cond = auto.create_property_condition(UIProperty::ClassName, Variant::from("MozillaWindowClass"), None)?;
        let tab_cond = auto.create_property_condition(UIProperty::ControlType, Variant::from(50019i32), None)?; // TabItem
        for w in root.find_all(TreeScope::Children, &win_cond)? {
            let Ok(tabs) = w.find_all(TreeScope::Descendants, &tab_cond) else { continue };
            for t in tabs {
                if tab_matches(s, &t.get_name().unwrap_or_default()) {
                    if let Ok(p) = t.get_pattern::<UISelectionItemPattern>() {
                        let _ = p.select();
                    }
                    if let Ok(h) = w.get_native_window_handle() {
                        let raw: isize = h.into();
                        bring_to_front(raw as HWND);
                    }
                    return Ok(true);
                }
            }
        }
        Ok(false)
    };
    run().unwrap_or(false)
}

/// Shows the tool in the browser: switches to its tab if one is open, otherwise opens it in the
/// default browser (which adds a tab to the window that is already open).
/// `fresh` = the tool has just started.
fn open_in_browser(s: &'static Spec, fresh: bool) {
    if std::env::var_os("STUDIO_LAUNCHER_NO_BROWSER").is_some() {
        // used by tests, so they never open browser windows; they read this note instead
        let note = format!("{} {} {}\n", s.key, if fresh { "fresh" } else { "reuse" }, if tool_url(s).is_some() { "link-ok" } else { "no-link" });
        if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(log_path("test-open")) {
            let _ = f.write_all(note.as_bytes());
        }
        return;
    }
    // A Frame & Signal tab left from an earlier start belongs to a session that has ended,
    // so a fresh start always gets a new tab.
    let reuse = !(fresh && s.key == "frame");
    if reuse && focus_open_tab(s) {
        return;
    }
    if let Some(url) = tool_url(s) {
        shell_open(&url);
    }
}

fn open_in_browser_bg(s: &'static Spec, fresh: bool) {
    thread::spawn(move || open_in_browser(s, fresh));
}

/// A named lock: Some(handle) if we now own it, None if someone else already has it.
fn take_lock(name: &str) -> Option<HANDLE> {
    let w = wide(name);
    unsafe {
        let h = CreateMutexW(std::ptr::null(), 0, w.as_ptr());
        if h.is_null() {
            return None;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            CloseHandle(h);
            return None;
        }
        Some(h)
    }
}

fn lock_held(name: &str) -> bool {
    let w = wide(name);
    unsafe {
        let h = OpenMutexW(SYNCHRONIZE, 0, w.as_ptr());
        if h.is_null() {
            false
        } else {
            CloseHandle(h);
            true
        }
    }
}

fn release(h: &mut Option<HANDLE>) {
    if let Some(x) = h.take() {
        unsafe { CloseHandle(x) };
    }
}

fn starting_lock(key: &str) -> String {
    format!("Local\\StudioLauncher.starting.{key}")
}

/// Every server the window starts goes into this job: when the launcher ends, they end with it.
fn make_job() -> HANDLE {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if !job.is_null() {
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
        }
        job
    }
}

// ------------------------------------------------------------------ control channel (Studio MCP)
//
// The one MCP server for Claude and ChatGPT ("Studio", in mcp\studio-mcp.mjs) asks this window to start
// or stop a tool. It finds the port and a random secret in %LOCALAPPDATA%\StudioLauncher\control.json,
// which exists only while the window is open. The window thread does all the starting and stopping,
// exactly as if the button was pressed.

#[derive(Default)]
struct Control {
    pending: Vec<(bool, usize)>, // (start?, tool)
    states: [u8; N],             // 0 stopped, 1 starting, 2 running, 3 stopping
    ports: [u16; N],
    notes: [String; N],
}
type Ctl = Arc<Mutex<Control>>;

fn control_file() -> PathBuf {
    local_appdata().join("StudioLauncher").join("control.json")
}

fn random_secret() -> String {
    use std::hash::{BuildHasher, Hasher};
    // RandomState is keyed from the operating system's random source
    let salt = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0);
    (0..4u64)
        .map(|i| {
            let mut h = std::collections::hash_map::RandomState::new().build_hasher();
            h.write_u64(salt ^ i ^ ((std::process::id() as u64) << 32));
            format!("{:016x}", h.finish())
        })
        .collect()
}

fn json_text(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push(' '),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn spawn_control(ctx: egui::Context) -> Ctl {
    let ctl: Ctl = Arc::new(Mutex::new(Control::default()));
    let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) else { return ctl };
    let Ok(port) = listener.local_addr().map(|a| a.port()) else { return ctl };
    let secret = random_secret();
    let file = control_file();
    let _ = fs::create_dir_all(file.parent().unwrap());
    let body = format!("{{\"port\":{port},\"secret\":\"{secret}\",\"pid\":{},\"version\":\"{}\"}}", std::process::id(), env!("CARGO_PKG_VERSION"));
    if fs::write(&file, body).is_err() {
        return ctl;
    }
    let shared = ctl.clone();
    thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let (shared, secret, ctx) = (shared.clone(), secret.clone(), ctx.clone());
            thread::spawn(move || control_reply(conn, port, &secret, &shared, &ctx));
        }
    });
    ctl
}

fn control_reply(mut c: TcpStream, port: u16, secret: &str, ctl: &Ctl, ctx: &egui::Context) {
    let _ = c.set_read_timeout(Some(Duration::from_millis(1500)));
    let _ = c.set_write_timeout(Some(Duration::from_millis(1500)));
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") && buf.len() < 8192 {
        match c.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    let first = text.split("\r\n").next().unwrap_or("");
    let mut parts = first.split(' ');
    let (method, path) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let header = |name: &str| {
        text.split("\r\n").skip(1).find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
        })
    };
    let send = |c: &mut TcpStream, code: &str, body: String| {
        let _ = write!(c, "HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}", body.len());
    };
    // Only a program on this PC that can read control.json knows the secret. A web page can neither
    // read the file nor send this header, and requests that carry an Origin are refused outright.
    let known = header("x-studio-launcher")
        .is_some_and(|v| v.len() == secret.len() && v.bytes().zip(secret.bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0);
    if !known || header("host").as_deref() != Some(format!("127.0.0.1:{port}").as_str()) || header("origin").is_some() {
        return send(&mut c, "403 Forbidden", "{\"error\":\"forbidden\"}".into());
    }
    if method == "GET" && path == "/status" {
        let g = ctl.lock().unwrap();
        let tools: Vec<String> = SPECS
            .iter()
            .enumerate()
            .map(|(i, s)| {
                let state = ["stopped", "starting", "running", "stopping"][g.states[i].min(3) as usize];
                format!("{{\"key\":\"{}\",\"name\":{},\"state\":\"{state}\",\"port\":{},\"note\":{}}}", s.key, json_text(s.name), g.ports[i], json_text(&g.notes[i]))
            })
            .collect();
        return send(&mut c, "200 OK", format!("{{\"launcher\":\"{}\",\"tools\":[{}]}}", env!("CARGO_PKG_VERSION"), tools.join(",")));
    }
    let wanted = [("/start/", true), ("/stop/", false)].into_iter().find_map(|(pre, start)| path.strip_prefix(pre).map(|key| (start, key)));
    if let (Some((start, key)), "POST") = (wanted, method) {
        let which: Vec<usize> = SPECS.iter().enumerate().filter(|(_, s)| key == "all" || s.key == key).map(|(i, _)| i).collect();
        if which.is_empty() {
            return send(&mut c, "404 Not Found", "{\"error\":\"unknown tool\"}".into());
        }
        ctl.lock().unwrap().pending.extend(which.into_iter().map(|i| (start, i)));
        ctx.request_repaint();
        return send(&mut c, "200 OK", "{\"ok\":true}".into());
    }
    send(&mut c, "404 Not Found", "{\"error\":\"not found\"}".into());
}

// ------------------------------------------------------------------ look

const BG: Color32 = Color32::from_rgb(14, 16, 20);
const CARD: Color32 = Color32::from_rgb(22, 25, 32);
const CARD_HI: Color32 = Color32::from_rgb(25, 29, 37);
const BORDER: Color32 = Color32::from_rgb(36, 40, 51);
const TEXT: Color32 = Color32::from_rgb(234, 237, 243);
const MUTED: Color32 = Color32::from_rgb(138, 145, 160);
const FAINT: Color32 = Color32::from_rgb(92, 98, 112);
const GREEN: Color32 = Color32::from_rgb(61, 220, 151);
const AMBER: Color32 = Color32::from_rgb(245, 184, 75);
const RED: Color32 = Color32::from_rgb(240, 106, 106);
const GREY: Color32 = Color32::from_rgb(74, 80, 96);

fn sb() -> FontFamily {
    FontFamily::Name("sb".into())
}

fn setup_style(ctx: &egui::Context) {
    let mut fonts = FontDefinitions::default();
    let load = |f: &str| fs::read(format!(r"C:\Windows\Fonts\{f}")).ok();
    if let (Some(reg), Some(semi)) = (load("segoeui.ttf"), load("seguisb.ttf")) {
        fonts.font_data.insert("segoe".into(), Arc::new(FontData::from_owned(reg)));
        fonts.font_data.insert("segoe_sb".into(), Arc::new(FontData::from_owned(semi)));
        fonts.families.entry(FontFamily::Proportional).or_default().insert(0, "segoe".into());
        let mut v = vec!["segoe_sb".to_string()];
        v.extend(fonts.families[&FontFamily::Proportional].iter().skip(1).cloned());
        fonts.families.insert(sb(), v);
    } else {
        let p = fonts.families[&FontFamily::Proportional].clone();
        fonts.families.insert(sb(), p);
    }
    ctx.set_fonts(fonts);
    ctx.set_visuals(egui::Visuals::dark());
    ctx.global_style_mut(|s| {
        s.visuals.panel_fill = BG;
        s.visuals.window_fill = BG;
        s.interaction.selectable_labels = false;
    });
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Primary,
    Ghost,
    Danger,
}

/// A soft pill button with an animated hover.
fn pill(ui: &mut egui::Ui, id: &str, label: &str, kind: Kind, width: f32, enabled: bool) -> bool {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(width, 34.0), Sense::hover());
    pill_at(ui, rect, id, label, kind, enabled)
}

fn pill_at(ui: &mut egui::Ui, rect: Rect, id: &str, label: &str, kind: Kind, enabled: bool) -> bool {
    let resp = ui.interact(rect, egui::Id::unique(("pill", id)), if enabled { Sense::click() } else { Sense::hover() });
    resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Button, enabled, id));
    let hov = ui.ctx().animate_bool_with_time(egui::Id::unique(id), enabled && resp.hovered(), 0.12);
    let down = enabled && resp.is_pointer_button_down_on();
    let (fill, text) = match kind {
        Kind::Primary => (lerp(TEXT, Color32::WHITE, hov), Color32::from_rgb(16, 18, 24)),
        Kind::Ghost => (lerp(Color32::from_rgb(32, 36, 46), Color32::from_rgb(44, 49, 62), hov), TEXT),
        Kind::Danger => (lerp(Color32::from_rgb(32, 36, 46), Color32::from_rgb(78, 36, 40), hov), lerp(Color32::from_rgb(244, 150, 150), Color32::WHITE, hov)),
    };
    let (fill, text) = if enabled { (fill, text) } else { (Color32::from_rgb(28, 31, 40), FAINT) };
    let r = if down { rect.shrink(1.0) } else { rect };
    ui.painter().rect_filled(r, CornerRadius::same(17), fill);
    ui.painter().text(r.center(), Align2::CENTER_CENTER, label, FontId::new(14.0, sb()), text);
    if enabled && resp.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    resp.clicked()
}

fn lerp(a: Color32, b: Color32, t: f32) -> Color32 {
    let m = |x: u8, y: u8| (x as f32 + (y as f32 - x as f32) * t).round() as u8;
    Color32::from_rgb(m(a.r(), b.r()), m(a.g(), b.g()), m(a.b(), b.b()))
}

fn status_dot(ui: &mut egui::Ui, color: Color32, pulse: bool) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(22.0, 42.0), Sense::hover());
    dot_at(ui, rect.center(), color, pulse);
}

fn dot_at(ui: &egui::Ui, c: egui::Pos2, color: Color32, pulse: bool) {
    let t = ui.input(|i| i.time) as f32;
    let a = if pulse { 0.45 + 0.55 * (t * 4.0).sin().abs() } else { 1.0 };
    if color != GREY {
        ui.painter().circle_filled(c, 10.0, color.gamma_multiply(0.16 * a));
    }
    ui.painter().circle_filled(c, 5.0, color.gamma_multiply(a));
}

fn ago(secs: u64) -> String {
    match secs {
        0..=59 => format!("{secs} s"),
        60..=3599 => format!("{} min", secs / 60),
        _ => format!("{} h {} min", secs / 3600, (secs % 3600) / 60),
    }
}

// ------------------------------------------------------------------ the main window

#[derive(Clone, Copy, PartialEq)]
enum St {
    Stopped,
    Starting,
    Running,
    Stopping,
}

struct Svc {
    spec: &'static Spec,
    child: Option<Child>,
    st: St,
    since: Instant,
    outside: bool,
    note: String,
    open_when_ready: bool,
    lock: Option<HANDLE>,
    deadline: Option<Instant>,
}

enum Act {
    Start(usize),
    Stop(usize),
    Open(usize),
    Log(usize),
}

/// What the background checker last saw for one tool. All slow checks (ports, locks, files) happen
/// on that thread so the window thread - which also runs window dragging - never waits on anything.
#[derive(Clone, Copy, Default, PartialEq)]
struct Probe {
    up: bool,
    port: u16,
    elsewhere: bool,
    has_log: bool,
}

type Probes = Arc<Mutex<[Probe; N]>>;

fn probe_now() -> [Probe; N] {
    let mut out = [Probe::default(); N];
    for (i, s) in SPECS.iter().enumerate() {
        let port = live_port(s);
        out[i] = Probe {
            up: port.is_some(),
            port: port.unwrap_or(s.port),
            elsewhere: lock_held(&starting_lock(s.key)),
            has_log: log_path(s.key).exists(),
        };
    }
    out
}

fn spawn_prober(ctx: egui::Context) -> Probes {
    let probes: Probes = Arc::new(Mutex::new(probe_now()));
    let q = probes.clone();
    thread::spawn(move || loop {
        thread::sleep(Duration::from_millis(350));
        let fresh = probe_now();
        let changed = {
            let mut g = q.lock().unwrap();
            let c = *g != fresh;
            *g = fresh;
            c
        };
        if changed {
            ctx.request_repaint();
        }
    });
    probes
}

struct Launcher {
    probes: Probes,
    svcs: Vec<Svc>,
    job: HANDLE,
    last_poll: Instant,
    ctl: Ctl,
    _gui_lock: Option<HANDLE>,
}

impl Launcher {
    fn new(gui_lock: Option<HANDLE>, ctx: egui::Context) -> Self {
        let mut me = Self {
            ctl: spawn_control(ctx.clone()),
            probes: spawn_prober(ctx),
            svcs: SPECS
                .iter()
                .map(|spec| Svc {
                    spec,
                    child: None,
                    st: St::Stopped,
                    since: Instant::now(),
                    outside: false,
                    note: String::new(),
                    open_when_ready: false,
                    lock: None,
                    deadline: None,
                })
                .collect(),
            job: make_job(),
            last_poll: Instant::now() - Duration::from_secs(5),
            _gui_lock: gui_lock,
        };
        me.poll();
        me
    }

    /// `open` = show the tool in the browser once it is ready (a click does; an assistant's request does not).
    fn start(&mut self, i: usize, open: bool) {
        let job = self.job;
        let pr = self.probes.lock().unwrap()[i];
        let s = &mut self.svcs[i];
        if s.st != St::Stopped {
            return;
        }
        s.note.clear();
        if pr.up {
            s.st = St::Running;
            s.outside = true;
            return;
        }
        if pr.elsewhere {
            s.st = St::Starting;
            s.since = Instant::now();
            s.note = "Already starting from the desktop shortcut".into();
            return;
        }
        s.lock = take_lock(&starting_lock(s.spec.key));
        match spawn_server(s.spec, false) {
            Ok(ch) => {
                if !job.is_null() {
                    unsafe { AssignProcessToJobObject(job, ch.as_raw_handle() as HANDLE) };
                }
                s.child = Some(ch);
                s.st = St::Starting;
                s.since = Instant::now();
                s.open_when_ready = open;
                s.outside = false;
            }
            Err(e) => {
                release(&mut s.lock);
                s.note = e;
            }
        }
    }

    fn stop(&mut self, i: usize) {
        let s = &mut self.svcs[i];
        if s.st == St::Stopped || s.st == St::Stopping {
            return;
        }
        let own = s.child.as_ref().map(|c| c.id());
        let spec = s.spec;
        s.st = St::Stopping;
        s.open_when_ready = false;
        s.note.clear();
        s.deadline = Some(Instant::now() + Duration::from_secs(10));
        thread::spawn(move || stop_tool(spec, own));
    }

    /// Does what assistants asked for through the control channel, and tells them what the window shows.
    fn serve_control(&mut self) {
        let asked: Vec<(bool, usize)> = std::mem::take(&mut self.ctl.lock().unwrap().pending);
        for (start, i) in asked {
            if start {
                self.start(i, false);
            } else {
                self.stop(i);
            }
        }
        let pr = *self.probes.lock().unwrap();
        let mut g = self.ctl.lock().unwrap();
        for (i, s) in self.svcs.iter().enumerate() {
            g.states[i] = match s.st {
                St::Stopped => 0,
                St::Starting => 1,
                St::Running => 2,
                St::Stopping => 3,
            };
            g.ports[i] = if pr[i].up { pr[i].port } else { 0 };
            if g.notes[i] != s.note {
                g.notes[i] = s.note.clone();
            }
        }
    }

    fn poll(&mut self) {
        self.last_poll = Instant::now();
        let pr = *self.probes.lock().unwrap();
        for (i, s) in self.svcs.iter_mut().enumerate() {
            let up = pr[i].up;
            let mut died = None;
            if let Some(ch) = &mut s.child {
                if let Ok(Some(code)) = ch.try_wait() {
                    died = Some(code);
                }
            }
            if let Some(code) = died {
                s.child = None;
                release(&mut s.lock);
                if s.st == St::Starting && !up {
                    s.note = format!("{} closed while starting (code {}). Open the log to see why.", s.spec.name, code.code().unwrap_or(-1));
                    s.st = St::Stopped;
                }
            }
            match s.st {
                St::Stopping => {
                    if !up && s.child.is_none() {
                        s.st = St::Stopped;
                        s.deadline = None;
                    } else if s.deadline.is_some_and(|d| Instant::now() > d) {
                        s.st = if up { St::Running } else { St::Stopped };
                        s.deadline = None;
                        s.note = "It did not stop in time. Try again.".into();
                    }
                }
                _ if up => {
                    if s.st != St::Running {
                        s.st = St::Running;
                        s.since = Instant::now();
                        if s.open_when_ready {
                            open_in_browser_bg(s.spec, true);
                        }
                        if s.child.is_some() || s.note.starts_with("Already") {
                            s.note.clear();
                        }
                    }
                    s.open_when_ready = false;
                    s.outside = s.child.is_none();
                    release(&mut s.lock);
                }
                _ => {
                    if s.child.is_some() || (s.lock.is_none() && pr[i].elsewhere) {
                        if s.st != St::Starting {
                            s.st = St::Starting;
                            s.since = Instant::now();
                        }
                    } else if s.st != St::Stopped {
                        if s.st == St::Running && s.note.is_empty() {
                            s.note = "Stopped by itself".into();
                        }
                        s.st = St::Stopped;
                    }
                }
            }
        }
    }

    fn stop_everything_now(&mut self) {
        // all at once, so closing the window stays quick
        let mut jobs = vec![];
        for s in &mut self.svcs {
            let (spec, own) = (s.spec, s.child.as_ref().map(|c| c.id()));
            jobs.push(thread::spawn(move || stop_tool(spec, own)));
            release(&mut s.lock);
        }
        for j in jobs {
            let _ = j.join();
        }
    }

    fn card(&self, ui: &mut egui::Ui, i: usize, acts: &mut Vec<Act>) {
        let s = &self.svcs[i];
        let w = ui.available_width();
        let (rect, _) = ui.allocate_exact_size(Vec2::new(w, 76.0), Sense::hover());
        let hov = ui.ctx().animate_bool_with_time(egui::Id::unique(("card", i)), ui.rect_contains_pointer(rect), 0.15);
        let p = ui.painter().clone();
        p.rect(rect, CornerRadius::same(16), lerp(CARD, CARD_HI, hov), Stroke::new(1.0, BORDER), egui::StrokeKind::Inside);
        let cy = rect.center().y;

        // status dot, centred on the card
        let (dot, pulse) = match s.st {
            St::Running => (GREEN, false),
            St::Starting | St::Stopping => (AMBER, true),
            St::Stopped => (if s.note.is_empty() { GREY } else { RED }, false),
        };
        dot_at(ui, egui::pos2(rect.left() + 28.0, cy), dot, pulse);

        // buttons, right to left, centred on the card
        let k = s.spec.key;
        let mut x = rect.right() - 16.0;
        let mut button = |ui: &mut egui::Ui, label: &str, kind: Kind, bw: f32, enabled: bool| -> bool {
            let r = Rect::from_min_size(egui::pos2(x - bw, cy - 17.0), Vec2::new(bw, 34.0));
            x -= bw + 8.0;
            pill_at(ui, r, &format!("{label} {}", s.spec.name), label, kind, enabled)
        };
        match s.st {
            St::Stopped => {
                if button(ui, "Start", Kind::Primary, 84.0, true) {
                    acts.push(Act::Start(i));
                }
            }
            St::Starting if s.child.is_none() => {
                button(ui, "Starting", Kind::Ghost, 92.0, false);
            }
            St::Starting => {
                if button(ui, "Cancel", Kind::Ghost, 84.0, true) {
                    acts.push(Act::Stop(i));
                }
            }
            St::Running => {
                if button(ui, "Stop", Kind::Danger, 70.0, true) {
                    acts.push(Act::Stop(i));
                }
                if button(ui, "Open", Kind::Primary, 74.0, true) {
                    acts.push(Act::Open(i));
                }
            }
            St::Stopping => {
                button(ui, "Stopping", Kind::Ghost, 92.0, false);
            }
        }
        let mut right_edge = x;
        if self.probes.lock().unwrap()[i].has_log && s.st != St::Stopping {
            let g = p.layout_no_wrap("Log".into(), FontId::new(13.0, FontFamily::Proportional), FAINT);
            let r = Rect::from_min_size(egui::pos2(x - g.size().x - 4.0, cy - 12.0), Vec2::new(g.size().x + 8.0, 24.0));
            let resp = ui.interact(r, egui::Id::unique((k, "log")), Sense::click());
            resp.widget_info(|| egui::WidgetInfo::labeled(egui::Role::Button, true, format!("Log {}", s.spec.name)));
            let col = if resp.hovered() { TEXT } else { FAINT };
            p.text(egui::pos2(r.center().x, cy), Align2::CENTER_CENTER, "Log", FontId::new(13.0, FontFamily::Proportional), col);
            if resp.hovered() {
                ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
            }
            if resp.on_hover_text("Open this tool's output log").clicked() {
                acts.push(Act::Log(i));
            }
            right_edge = r.left() - 6.0;
        }

        // name + port on the first line, status on the second; never runs under the buttons
        let left = rect.left() + 50.0;
        let max_w = (right_edge - left - 8.0).max(40.0);
        let name = p.layout_no_wrap(s.spec.name.into(), FontId::new(16.5, sb()), TEXT);
        let top = cy - 19.0;
        let name_h = name.size().y;
        let name_w = name.size().x;
        p.galley(egui::pos2(left, top), name, TEXT);
        // the port it answers on (Frame & Signal only has one while it runs)
        let live = self.probes.lock().unwrap()[i].port;
        let port = p.layout_no_wrap(format!(":{live}"), FontId::new(12.0, FontFamily::Proportional), FAINT);
        let port_h = port.size().y;
        if live != 0 && name_w + 6.0 + port.size().x < max_w {
            p.galley(egui::pos2(left + name_w + 6.0, top + name_h - port_h - 2.0), port, FAINT);
        }
        let secs = s.since.elapsed().as_secs();
        let (line, col) = match s.st {
            St::Running if s.outside => ("Running \u{00b7} started elsewhere".to_string(), MUTED),
            St::Running => (format!("Running \u{00b7} {}", ago(secs)), MUTED),
            St::Starting if !s.note.is_empty() => (s.note.clone(), AMBER),
            St::Starting => (format!("Starting\u{2026} {}", ago(secs)), AMBER),
            St::Stopping => ("Stopping\u{2026}".to_string(), AMBER),
            St::Stopped if !s.note.is_empty() => (s.note.clone(), Color32::from_rgb(244, 150, 150)),
            St::Stopped => ("Stopped".to_string(), FAINT),
        };
        let mut job = egui::text::LayoutJob::simple_singleline(line.clone(), FontId::new(13.0, FontFamily::Proportional), col);
        job.wrap = egui::text::TextWrapping::truncate_at_width(max_w);
        let g = ui.ctx().fonts_mut(|f| f.layout_job(job));
        let truncated = g.elided;
        let r = Rect::from_min_size(egui::pos2(left, cy + 3.0), g.size());
        p.galley(r.min, g, col);
        if truncated {
            ui.interact(r, egui::Id::unique((k, "note")), Sense::hover()).on_hover_text(line);
        }
    }
}

impl eframe::App for Launcher {
    fn logic(&mut self, _ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if self.last_poll.elapsed() > Duration::from_millis(150) {
            self.poll();
        }
        self.serve_control();
    }

    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        let busy = self.svcs.iter().any(|s| matches!(s.st, St::Starting | St::Stopping));
        if busy {
            ctx.request_repaint_after(Duration::from_millis(33));
        } else {
            ctx.request_repaint_after(Duration::from_millis(700));
        }

        let mut acts = vec![];
        egui::CentralPanel::default()
            .frame(egui::Frame::new().fill(BG).inner_margin(Margin { left: 22, right: 22, top: 20, bottom: 16 }))
            .show(ui, |ui| {
                ui.spacing_mut().item_spacing = Vec2::ZERO;
                let w = ui.available_width();
                let p = ui.painter().clone();

                // header: title + subtitle on the left, status badge on the right
                let (hdr, _) = ui.allocate_exact_size(Vec2::new(w, 48.0), Sense::hover());
                p.text(hdr.left_top(), Align2::LEFT_TOP, "Studio Launcher", FontId::new(22.0, sb()), TEXT);
                p.text(egui::pos2(hdr.left(), hdr.top() + 31.0), Align2::LEFT_TOP, "Start, open and stop your local tools", FontId::new(13.5, FontFamily::Proportional), MUTED);
                let n = self.svcs.iter().filter(|s| s.st == St::Running).count();
                let (txt, col) = if n == 0 { ("Nothing running".to_string(), MUTED) } else { (format!("{n} of {N} running"), GREEN) };
                let g = p.layout_no_wrap(txt, FontId::new(12.5, sb()), col);
                let bw = g.size().x + 30.0;
                let badge = Rect::from_min_size(egui::pos2(hdr.right() - bw, hdr.center().y - 12.0), Vec2::new(bw, 24.0));
                p.rect_filled(badge, CornerRadius::same(12), col.gamma_multiply(0.12));
                p.circle_filled(egui::pos2(badge.left() + 12.0, badge.center().y), 3.5, col);
                p.galley(egui::pos2(badge.left() + 21.0, badge.center().y - g.size().y / 2.0), g, col);

                ui.add_space(18.0);
                for i in 0..self.svcs.len() {
                    if i > 0 {
                        ui.add_space(10.0);
                    }
                    self.card(ui, i, &mut acts);
                }
                ui.add_space(14.0);

                // footer buttons
                let (row, _) = ui.allocate_exact_size(Vec2::new(w, 34.0), Sense::hover());
                let any_stopped = self.svcs.iter().any(|s| s.st == St::Stopped);
                let any_on = self.svcs.iter().any(|s| matches!(s.st, St::Running | St::Starting));
                let at = |x: f32, bw: f32| Rect::from_min_size(egui::pos2(x, row.top()), Vec2::new(bw, 34.0));
                if pill_at(ui, at(row.left(), 92.0), "Start all", "Start all", Kind::Ghost, any_stopped) {
                    acts.extend((0..self.svcs.len()).map(Act::Start));
                }
                if pill_at(ui, at(row.left() + 100.0, 88.0), "Stop all", "Stop all", Kind::Ghost, any_on) {
                    acts.extend((0..self.svcs.len()).map(Act::Stop));
                }
                if pill_at(ui, at(row.right() - 76.0, 76.0), "Quit", "Quit", Kind::Danger, true) {
                    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                }

                ui.add_space(14.0);
                let (foot, _) = ui.allocate_exact_size(Vec2::new(w, 16.0), Sense::hover());
                p.text(foot.center(), Align2::CENTER_CENTER, "Closing this window stops everything", FontId::new(12.0, FontFamily::Proportional), FAINT);
            });

        for a in acts {
            match a {
                Act::Start(i) => self.start(i, true),
                Act::Stop(i) => self.stop(i),
                Act::Open(i) => open_in_browser_bg(self.svcs[i].spec, false),
                Act::Log(i) => shell_open(&log_path(self.svcs[i].spec.key).to_string_lossy()),
            }
        }
    }

    fn on_exit(&mut self, _gl: Option<&eframe::glow::Context>) {
        let _ = fs::remove_file(control_file());
        self.stop_everything_now();
    }

    fn clear_color(&self, _v: &egui::Visuals) -> [f32; 4] {
        BG.to_normalized_gamma_f32()
    }
}

// ------------------------------------------------------------------ desktop-shortcut mode

struct Splash {
    up: Arc<AtomicBool>,
    spec: &'static Spec,
    child: Option<Child>,
    t0: Instant,
    error: Option<String>,
    done_at: Option<Instant>,
    _lock: Option<HANDLE>,
    last_poll: Instant,
}

impl eframe::App for Splash {
    // runs every tick even when the window is not being painted, so it always finishes and closes
    fn logic(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        ctx.request_repaint_after(Duration::from_millis(33));
        if self.error.is_none() && self.done_at.is_none() && self.last_poll.elapsed() > Duration::from_millis(400) {
            self.last_poll = Instant::now();
            if self.up.load(Ordering::Relaxed) {
                open_in_browser_bg(self.spec, true);
                self.done_at = Some(Instant::now());
                // backstop: the server runs on its own, so this little window may always leave
                thread::spawn(|| {
                    thread::sleep(Duration::from_millis(1500));
                    std::process::exit(0);
                });
            } else if let Some(ch) = &mut self.child {
                if let Ok(Some(code)) = ch.try_wait() {
                    self.error = Some(format!("{} closed while starting (code {}).", self.spec.name, code.code().unwrap_or(-1)));
                }
            } else if self.t0.elapsed() > Duration::from_secs(300) {
                self.error = Some(format!("{} did not start within 5 minutes.", self.spec.name));
            }
        }
        if self.done_at.is_some_and(|d| d.elapsed() > Duration::from_millis(900)) {
            ctx.send_viewport_cmd(egui::ViewportCommand::Close);
        }
    }

    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        let full = ui.max_rect();
        let drag = ui.interact(full, egui::Id::unique("drag"), Sense::drag());
        if drag.drag_started() {
            ctx.send_viewport_cmd(egui::ViewportCommand::StartDrag);
        }
        ui.painter().rect(full.shrink(0.5), CornerRadius::same(14), CARD, Stroke::new(1.0, BORDER), egui::StrokeKind::Inside);
        let inner = full.shrink2(Vec2::new(20.0, 16.0));
        ui.scope_builder(egui::UiBuilder::new().max_rect(inner), |ui| {
            ui.horizontal(|ui| {
                let (col, pulse) = if self.error.is_some() {
                    (RED, false)
                } else if self.done_at.is_some() {
                    (GREEN, false)
                } else {
                    (AMBER, true)
                };
                status_dot(ui, col, pulse);
                ui.add_space(4.0);
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 3.0;
                    let head = if self.error.is_some() {
                        format!("{} did not start", self.spec.name)
                    } else if self.done_at.is_some() {
                        format!("{} is ready", self.spec.name)
                    } else {
                        format!("Starting {}\u{2026}", self.spec.name)
                    };
                    ui.label(egui::RichText::new(head).font(FontId::new(16.0, sb())).color(TEXT));
                    let sub = match &self.error {
                        Some(e) => e.clone(),
                        None if self.done_at.is_some() => "Opening it in your browser".into(),
                        None => format!("{} \u{00b7} opens in your browser when ready", ago(self.t0.elapsed().as_secs())),
                    };
                    ui.add(egui::Label::new(egui::RichText::new(sub).size(12.5).color(MUTED)).truncate());
                });
            });
            if self.error.is_some() {
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 8.0;
                    if pill(ui, "Open log", "Open log", Kind::Ghost, 96.0, true) {
                        shell_open(&log_path(self.spec.key).to_string_lossy());
                    }
                    if pill(ui, "Close", "Close", Kind::Primary, 76.0, true) {
                        ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                    }
                });
            } else {
                // thin indeterminate progress line along the bottom
                let y = full.bottom() - 14.0;
                let track = Rect::from_min_max(egui::pos2(inner.left(), y), egui::pos2(inner.right(), y + 3.0));
                ui.painter().rect_filled(track, CornerRadius::same(2), Color32::from_rgb(34, 38, 48));
                let w = track.width();
                let (a, b) = if self.done_at.is_some() {
                    (0.0, w)
                } else {
                    let t = (ui.input(|i| i.time) as f32 * 0.6).fract();
                    let x = -0.3 * w + t * 1.3 * w;
                    (x.max(0.0), (x + 0.3 * w).min(w))
                };
                let bar = Rect::from_min_max(egui::pos2(track.left() + a, y), egui::pos2(track.left() + b, y + 3.0));
                ui.painter().rect_filled(bar, CornerRadius::same(2), if self.done_at.is_some() { GREEN } else { AMBER });
            }
        });
    }

    fn clear_color(&self, _v: &egui::Visuals) -> [f32; 4] {
        [0.0, 0.0, 0.0, 0.0]
    }
}

// ------------------------------------------------------------------ start-up

fn icon() -> egui::IconData {
    egui::IconData { rgba: include_bytes!("../assets/icon64.rgba").to_vec(), width: 64, height: 64 }
}

fn main() -> eframe::Result {
    let args: Vec<String> = std::env::args().collect();
    if let Some(pos) = args.iter().position(|a| a == "--open") {
        let key = args.get(pos + 1).map(|s| s.to_lowercase()).unwrap_or_default();
        let Some(spec) = SPECS.iter().find(|s| s.key == key || s.name.to_lowercase().replace(' ', "") == key) else {
            return Ok(());
        };
        return shortcut_mode(spec);
    }

    let Some(gui_lock) = take_lock("Local\\StudioLauncher.window") else {
        // already open: bring that window to the front instead of opening a second one
        let t = wide(TITLE);
        unsafe {
            let h = FindWindowW(std::ptr::null(), t.as_ptr());
            if !h.is_null() {
                ShowWindow(h, SW_RESTORE);
                SetForegroundWindow(h);
            }
        }
        return Ok(());
    };

    let opts = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title(TITLE)
            .with_inner_size([480.0, 428.0])
            .with_resizable(false)
            .with_maximize_button(false)
            .with_icon(Arc::new(icon())),
        centered: true,
        glow_options: eframe::egui_glow::GlowConfiguration { vsync: false, ..Default::default() },
        ..Default::default()
    };
    eframe::run_native(
        TITLE,
        opts,
        Box::new(move |cc| {
            setup_style(&cc.egui_ctx);
            Ok(Box::new(Launcher::new(Some(gui_lock), cc.egui_ctx.clone())))
        }),
    )
}

fn shortcut_mode(spec: &'static Spec) -> eframe::Result {
    if live_port(spec).is_some() {
        open_in_browser(spec, false);
        return Ok(());
    }
    // someone (the launcher window or another click) is already starting it: let that one finish
    let Some(lock) = take_lock(&starting_lock(spec.key)) else {
        return Ok(());
    };
    let (child, error) = match spawn_server(spec, true) {
        Ok(c) => (Some(c), None),
        Err(e) => (None, Some(e)),
    };
    let up = Arc::new(AtomicBool::new(false));
    let flag = up.clone();
    thread::spawn(move || loop {
        if live_port(spec).is_some() {
            flag.store(true, Ordering::Relaxed);
            return;
        }
        thread::sleep(Duration::from_millis(300));
    });
    let opts = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title(format!("Starting {}", spec.name))
            .with_inner_size([380.0, 96.0])
            .with_decorations(false)
            .with_transparent(true)
            .with_resizable(false)
            .with_always_on_top()
            .with_taskbar(false)
            .with_icon(Arc::new(icon())),
        centered: true,
        glow_options: eframe::egui_glow::GlowConfiguration { vsync: false, ..Default::default() },
        ..Default::default()
    };
    eframe::run_native(
        "Studio Launcher splash",
        opts,
        Box::new(move |cc| {
            setup_style(&cc.egui_ctx);
            Ok(Box::new(Splash {
                spec,
                child,
                t0: Instant::now(),
                error,
                done_at: None,
                _lock: Some(lock),
                up,
                last_poll: Instant::now(),
            }))
        }),
    )
}
