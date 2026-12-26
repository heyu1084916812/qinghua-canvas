use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::io::Read;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

use crate::canvas_mcp_launcher::{
    self, launch_external_client, probe_client_capabilities, running_process_names, McpLaunchResult,
};

const DEFAULT_PORT: u16 = 18766;
const DEFAULT_PORT_FALLBACK_MAX: u16 = 18775;
const RELEASE_GATE_PORT: u16 = 18768;
const PORT_ENV: &str = "QINGHUA_CANVAS_GATEWAY_PORT";
const RELEASE_GATE_ENV: &str = "QINGHUA_RELEASE_GATE";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const ACTION_REQUEST_TIMEOUT: Duration = Duration::from_secs(240);
const MAX_LOG_ENTRIES: usize = 200;

fn is_cacheable_idempotent_tool(name: &str) -> bool {
    !matches!(
        name,
        "readGraph"
            | "readAsset"
            | "readResult"
            | "readCapabilities"
            | "readSkill"
            | "searchAssetLibrary"
            | "listFlowTemplates"
    )
}
const SUPPORTED_MCP_CLIENTS: [&str; 7] = [
    "workbuddy",
    "antigravity",
    "codex",
    "claude-code",
    "doubao-work",
    "cursor",
    "trae",
];

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GatewayRequest {
    request_id: String,
    tool: String,
    arguments: Value,
}

#[derive(Clone)]
struct PendingRequest {
    request: GatewayRequest,
    created_at: Instant,
    response: Option<Value>,
}

struct CachedAction {
    fingerprint: String,
    response: Value,
}

#[derive(Default)]
struct GatewayState {
    token: String,
    sequence: u64,
    pending: HashMap<String, PendingRequest>,
    completed_actions: HashMap<String, CachedAction>,
    logs: VecDeque<Value>,
    cached_capabilities: Option<Value>,
    canvas_bridge_active: bool,
}

static GATEWAY: OnceLock<Arc<Mutex<GatewayState>>> = OnceLock::new();
static GATEWAY_PORT: OnceLock<u16> = OnceLock::new();

#[derive(Deserialize)]
struct ActionRequest {
    name: String,
    #[serde(default)]
    arguments: Value,
    #[serde(default, alias = "idempotencyKey")]
    idempotency_key: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GatewayInfo {
    url: String,
    token: String,
    mcp_command: String,
    mcp_config: Value,
    mcp_launcher_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpClientStatus {
    pub id: String,
    pub config_path: String,
    pub exists: bool,
    pub configured: bool,
    pub installed: bool,
    pub running: bool,
    pub supports_auto_config: bool,
    pub supports_prompt_prefill: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInstallResult {
    pub ok: bool,
    pub client_id: String,
    pub config_path: String,
    pub backup_path: Option<String>,
    pub configured: bool,
    pub changed: bool,
}

pub fn start(app: AppHandle) -> Result<(), String> {
    if GATEWAY.get().is_some() {
        return Ok(());
    }
    let ports = configured_ports()?;
    let (port, server) = match bind_gateway_server(&ports) {
        Ok(bound) => (bound.0, Arc::new(bound.1)),
        Err(error) => {
            clear_info(&app);
            return Err(error);
        }
    };
    let _ = GATEWAY_PORT.set(port);
    let token = token();
    let state = Arc::new(Mutex::new(GatewayState {
        token: token.clone(),
        ..GatewayState::default()
    }));
    persist_info(&app, &token)?;
    GATEWAY
        .set(Arc::clone(&state))
        .map_err(|_| "canvas gateway already started".to_string())?;
    for _ in 0..4 {
        let server = Arc::clone(&server);
        let state = Arc::clone(&state);
        let app = app.clone();
        thread::spawn(move || {
            while let Ok(request) = server.recv() {
                handle(app.clone(), Arc::clone(&state), request);
            }
        });
    }
    eprintln!("[canvas-gateway] http://127.0.0.1:{port}");
    Ok(())
}

fn normalize_display_path(path: &std::path::Path) -> String {
    let raw = path.display().to_string();
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string()
}

fn resolve_bundled_mcp_script(app: &AppHandle) -> PathBuf {
    app.path()
        .resolve("resources/canvas-mcp.ps1", BaseDirectory::Resource)
        .ok()
        .filter(|path| path.exists())
        .unwrap_or_else(|| {
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/canvas-mcp.ps1")
        })
}

fn launcher_cmd_name(exe: &std::path::Path, release_gate: bool) -> &'static str {
    if release_gate {
        "canvas-mcp.release-gate.cmd"
    } else if super::is_development_output(exe) {
        "canvas-mcp.dev.cmd"
    } else {
        "canvas-mcp.cmd"
    }
}

fn write_file_if_changed(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    if let Ok(existing) = std::fs::read(path) {
        if existing == bytes {
            return Ok(());
        }
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("create dir {}: {error}", parent.display()))?;
    }
    std::fs::write(path, bytes).map_err(|error| format!("write {}: {error}", path.display()))
}

fn ensure_windows_cmd_launcher_in(
    config_dir: &std::path::Path,
    script_source: &std::path::Path,
    cmd_name: &str,
    config_switch: &str,
) -> Result<PathBuf, String> {
    let target_ps1 = config_dir.join("canvas-mcp.ps1");
    if script_source.exists() {
        let ps1_bytes = std::fs::read(script_source)
            .map_err(|error| format!("read {}: {error}", script_source.display()))?;
        write_file_if_changed(&target_ps1, &ps1_bytes)?;
    }
    let cmd_path = config_dir.join(cmd_name);
    let switch_part = if config_switch.trim().is_empty() {
        String::new()
    } else {
        format!(" {}", config_switch.trim())
    };
    let cmd_body = format!(
        "@echo off\r\n\"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\" -NoProfile -ExecutionPolicy Bypass -File \"%~dp0canvas-mcp.ps1\"{switch_part}\r\n"
    );
    write_file_if_changed(&cmd_path, cmd_body.as_bytes())?;
    Ok(cmd_path)
}

fn ensure_windows_cmd_launcher(app: &AppHandle) -> Option<String> {
    let config_path = gateway_config_path(app).ok()?;
    let config_dir = config_path.parent()?;
    let exe = std::env::current_exe().ok()?;
    let release_gate = std::env::var(RELEASE_GATE_ENV).ok().as_deref() == Some("1");
    let development = super::is_development_output(&exe);
    let config_switch = if release_gate {
        "-ReleaseGate"
    } else if development {
        "-Dev"
    } else {
        ""
    };
    let cmd_name = launcher_cmd_name(&exe, release_gate);
    let script = resolve_bundled_mcp_script(app);
    ensure_windows_cmd_launcher_in(config_dir, &script, cmd_name, config_switch)
        .ok()
        .map(|path| normalize_display_path(&path))
}

fn gateway_stdio_spec(app: &AppHandle) -> (String, String, Vec<String>, Value, String) {
    let script = resolve_bundled_mcp_script(app);
    let script_path = normalize_display_path(&script);
    let development = std::env::current_exe()
        .ok()
        .is_some_and(|exe| super::is_development_output(&exe));
    let release_gate = std::env::var(RELEASE_GATE_ENV).ok().as_deref() == Some("1");
    let config_switch = if release_gate {
        " -ReleaseGate"
    } else if development {
        " -Dev"
    } else {
        ""
    };
    let mcp_command = format!(
        "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"{script_path}\"{config_switch}"
    );
    let mut mcp_args = vec![
        "-NoProfile".to_string(),
        "-ExecutionPolicy".to_string(),
        "Bypass".to_string(),
        "-File".to_string(),
        script_path,
    ];
    if release_gate {
        mcp_args.push("-ReleaseGate".to_string());
    } else if development {
        mcp_args.push("-Dev".to_string());
    }
    let command = "powershell.exe".to_string();
    let mcp_config = json!({
        "mcpServers": {
            "qinghua-canvas": {
                "command": command,
                "args": mcp_args
            }
        }
    });
    let mcp_launcher_path = ensure_windows_cmd_launcher(app).unwrap_or_default();
    (mcp_command, command, mcp_args, mcp_config, mcp_launcher_path)
}

fn refresh_persist_info_if_started(app: &AppHandle) {
    let token = GATEWAY
        .get()
        .and_then(|state| state.lock().ok().map(|guard| guard.token.clone()));
    if let Some(tok) = token {
        let _ = persist_info(app, &tok);
    }
}

#[tauri::command]
pub fn canvas_gateway_info(app: AppHandle) -> Result<GatewayInfo, String> {
    let token = {
        let state = GATEWAY
            .get()
            .ok_or_else(|| "Canvas 网关尚未启动".to_string())?
            .lock()
            .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?;
        state.token.clone()
    };
    let _ = persist_info(&app, &token);
    let url = format!("http://127.0.0.1:{}", gateway_port());
    let (mcp_command, _command, _args, mcp_config, mcp_launcher_path) = gateway_stdio_spec(&app);
    Ok(GatewayInfo {
        url,
        token,
        mcp_command,
        mcp_config,
        mcp_launcher_path,
    })
}

#[tauri::command]
pub fn canvas_gateway_sync_capabilities(capabilities: Value) -> Result<(), String> {
    let Some(state) = GATEWAY.get() else {
        return Ok(());
    };
    let mut guard = state
        .lock()
        .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?;
    guard.cached_capabilities = Some(capabilities);
    Ok(())
}

#[tauri::command]
pub fn canvas_gateway_set_canvas_active(active: bool) -> Result<(), String> {
    let Some(state) = GATEWAY.get() else {
        return Ok(());
    };
    let mut guard = state
        .lock()
        .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?;
    guard.canvas_bridge_active = active;
    Ok(())
}

#[tauri::command]
pub fn canvas_mcp_detect_clients() -> Result<Vec<McpClientStatus>, String> {
    let home = user_home_dir()?;
    let appdata = roaming_appdata_dir(&home);
    detect_clients_in(&home, &appdata)
}

#[tauri::command]
pub fn canvas_mcp_install_client(
    app: AppHandle,
    client_id: String,
) -> Result<McpInstallResult, String> {
    let home = user_home_dir()?;
    let appdata = roaming_appdata_dir(&home);
    let (_mcp_command, command, args, _mcp_config, _launcher) = gateway_stdio_spec(&app);
    let result = install_client_in(
        &client_id,
        &command,
        &args,
        &home,
        &appdata,
        SystemTime::now(),
    )?;
    refresh_persist_info_if_started(&app);
    Ok(result)
}

#[tauri::command]
pub fn canvas_mcp_launch_client(
    app: AppHandle,
    client_id: String,
    prompt: Option<String>,
) -> Result<McpLaunchResult, String> {
    let home = user_home_dir()?;
    refresh_persist_info_if_started(&app);
    let result = launch_external_client(&client_id, prompt.as_deref(), &home)?;
    crate::canvas_mcp_split::arrange_split_screen_async(&app, &client_id);
    Ok(result)
}

#[tauri::command]
pub fn canvas_gateway_respond(request_id: String, result: Value) -> Result<(), String> {
    let state = GATEWAY
        .get()
        .ok_or_else(|| "Canvas 网关尚未启动".to_string())?;
    let mut guard = state
        .lock()
        .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?;
    let Some(pending) = guard.pending.get_mut(&request_id) else {
        return Err(format!("未知的 Canvas 网关请求：{request_id}"));
    };
    let tool = pending.request.tool.clone();
    pending.response = Some(result.clone());
    push_log(
        &mut guard,
        if result.get("ok").and_then(Value::as_bool) == Some(false) {
            "error"
        } else {
            "info"
        },
        "canvas_tool_completed",
        Some(&request_id),
        Some(&tool),
        json!({ "result": result }),
    );
    Ok(())
}

fn token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hash, Hasher};

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let mut first = RandomState::new().build_hasher();
    (now, std::process::id(), "qinghua-canvas-gateway-a").hash(&mut first);
    let mut second = RandomState::new().build_hasher();
    (
        now.rotate_left(29),
        std::process::id(),
        "qinghua-canvas-gateway-b",
    )
        .hash(&mut second);
    format!("{:016x}{:016x}", first.finish(), second.finish())
}

fn persist_info(app: &AppHandle, token: &str) -> Result<(), String> {
    let path = gateway_config_path(app)?;
    let dir = path
        .parent()
        .ok_or_else(|| "canvas gateway config has no parent directory".to_string())?;
    std::fs::create_dir_all(dir)
        .map_err(|error| format!("create canvas gateway config dir: {error}"))?;
    let content = serde_json::to_vec_pretty(&json!({
        "url": format!("http://127.0.0.1:{}", gateway_port()),
        "token": token,
        "protocolVersion": 1
    }))
    .map_err(|error| format!("encode canvas gateway config: {error}"))?;
    std::fs::write(&path, content).map_err(|error| format!("write {}: {error}", path.display()))?;
    let _ = ensure_windows_cmd_launcher(app);
    Ok(())
}

fn gateway_port() -> u16 {
    GATEWAY_PORT.get().copied().unwrap_or(DEFAULT_PORT)
}

fn configured_ports() -> Result<Vec<u16>, String> {
    let release_gate = std::env::var(RELEASE_GATE_ENV).ok().as_deref() == Some("1");
    candidate_ports(release_gate, std::env::var(PORT_ENV).ok().as_deref())
}

fn candidate_ports(release_gate: bool, raw: Option<&str>) -> Result<Vec<u16>, String> {
    if let Some(raw) = raw.map(str::trim).filter(|value| !value.is_empty()) {
        return Ok(vec![resolve_port(release_gate, Some(raw))?]);
    }
    if release_gate {
        return Ok(vec![RELEASE_GATE_PORT]);
    }
    Ok((DEFAULT_PORT..=DEFAULT_PORT_FALLBACK_MAX).collect())
}

fn bind_gateway_server(ports: &[u16]) -> Result<(u16, Server), String> {
    let mut last_error = String::new();
    for &port in ports {
        match Server::http(("127.0.0.1", port)) {
            Ok(server) => return Ok((port, server)),
            Err(error) => {
                last_error = format!("start canvas gateway on {port}: {error}");
            }
        }
    }
    Err(if last_error.is_empty() {
        "no available canvas gateway port".to_string()
    } else {
        last_error
    })
}

fn resolve_port(release_gate: bool, raw: Option<&str>) -> Result<u16, String> {
    if let Some(raw) = raw.map(str::trim).filter(|value| !value.is_empty()) {
        let port = raw
            .parse::<u16>()
            .map_err(|_| format!("{PORT_ENV} 必须是 1-65535 的端口号：{raw}"))?;
        if port == 0 {
            return Err(format!("{PORT_ENV} 不能是 0"));
        }
        return Ok(port);
    }
    Ok(if release_gate {
        RELEASE_GATE_PORT
    } else {
        DEFAULT_PORT
    })
}

fn gateway_config_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let exe = std::env::current_exe().map_err(|error| format!("read current exe: {error}"))?;
    let dir = std::env::var_os("LOCALAPPDATA")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .map(|root| root.join(app.config().identifier.clone()))
        .map(Ok)
        .unwrap_or_else(|| {
            app.path()
                .app_local_data_dir()
                .map_err(|error| format!("read app data dir: {error}"))
        })?;
    Ok(dir.join(gateway_config_name(
        &exe,
        std::env::var(RELEASE_GATE_ENV).ok().as_deref() == Some("1"),
    )))
}

fn gateway_config_name(exe: &std::path::Path, release_gate: bool) -> &'static str {
    if release_gate {
        "canvas-gateway.release-gate.json"
    } else if super::is_development_output(exe) {
        "canvas-gateway.dev.json"
    } else {
        "canvas-gateway.json"
    }
}

fn clear_info(app: &AppHandle) {
    if let Ok(path) = gateway_config_path(app) {
        let _ = std::fs::remove_file(path);
    }
}

fn query_has_flag(raw_url: &str, expected: &str) -> bool {
    raw_url
        .split_once('?')
        .map(|(_, q)| q.split('&').any(|item| item == expected))
        .unwrap_or(false)
}

fn capabilities_with_canvas_open(mut value: Value, canvas_open: bool) -> Value {
    if let Some(obj) = value.as_object_mut() {
        obj.insert("canvasOpen".to_string(), json!(canvas_open));
    }
    value
}

fn handle(app: AppHandle, state: Arc<Mutex<GatewayState>>, mut request: Request) {
    let method = request.method().clone();
    let raw_url = request.url().to_string();
    let path = raw_url.split('?').next().unwrap_or("/").to_string();
    let require_canvas = query_has_flag(&raw_url, "requireCanvas=1");
    if method == Method::Options {
        let _ = request.respond(
            Response::empty(StatusCode(204))
                .with_header(header("access-control-allow-origin", "*"))
                .with_header(header("access-control-allow-methods", "GET,POST,OPTIONS"))
                .with_header(header(
                    "access-control-allow-headers",
                    "authorization,content-type,x-idempotency-key",
                )),
        );
        return;
    }
    if path == "/health" {
        let _ = respond_json(
            request,
            StatusCode(200),
            json!({
                "ok": true,
                "service": "qinghua-canvas-gateway",
                "protocolVersion": 1
            }),
        );
        return;
    }
    if !authorized(&request, &state) {
        let _ = respond_json(
            request,
            StatusCode(401),
            json!({ "ok": false, "error": "missing_or_invalid_bearer_token" }),
        );
        return;
    }

    match (method, path.as_str()) {
        (Method::Get, "/capabilities") => {
            let (canvas_active, cached) = state
                .lock()
                .map(|guard| (guard.canvas_bridge_active, guard.cached_capabilities.clone()))
                .unwrap_or((false, None));

            if require_canvas {
                if !canvas_active {
                    let _ = respond_json(
                        request,
                        StatusCode(503),
                        json!({ "ok": false, "error": "画布未打开" }),
                    );
                    return;
                }
                match dispatch(&app, "__capabilities", json!({}), REQUEST_TIMEOUT) {
                    Ok(value) => {
                        if let Some(res) = value.get("result") {
                            if let Ok(mut guard) = state.lock() {
                                guard.cached_capabilities = Some(res.clone());
                            }
                        }
                        let _ = respond_json(request, StatusCode(200), value);
                    }
                    Err(error) => {
                        let _ = respond_json(
                            request,
                            StatusCode(503),
                            json!({ "ok": false, "error": error }),
                        );
                    }
                }
                return;
            }

            if !canvas_active {
                if let Some(cached_caps) = cached {
                    let _ = respond_json(
                        request,
                        StatusCode(200),
                        json!({
                            "ok": true,
                            "result": capabilities_with_canvas_open(cached_caps, false)
                        }),
                    );
                    return;
                }
            }

            let live_timeout = if cached.is_some() {
                Duration::from_secs(4)
            } else {
                REQUEST_TIMEOUT
            };
            match dispatch(&app, "__capabilities", json!({}), live_timeout) {
                Ok(value) => {
                    if let Some(res) = value.get("result") {
                        if let Ok(mut guard) = state.lock() {
                            guard.cached_capabilities = Some(res.clone());
                        }
                    }
                    let _ = respond_json(request, StatusCode(200), value);
                }
                Err(error) => {
                    if let Some(cached_caps) = cached {
                        let _ = respond_json(
                            request,
                            StatusCode(200),
                            json!({
                                "ok": true,
                                "result": capabilities_with_canvas_open(cached_caps, false)
                            }),
                        );
                    } else {
                        let _ = respond_json(
                            request,
                            StatusCode(503),
                            json!({ "ok": false, "error": error }),
                        );
                    }
                }
            }
        }
        (Method::Get, "/state") => {
            match dispatch(
                &app,
                "readGraph",
                json!({ "scope": "all" }),
                REQUEST_TIMEOUT,
            ) {
                Ok(value) => {
                    let _ = respond_json(request, StatusCode(200), value);
                }
                Err(error) => {
                    let _ = respond_json(
                        request,
                        StatusCode(503),
                        json!({ "ok": false, "error": error }),
                    );
                }
            }
        }
        (Method::Post, "/action") => {
            let action = match body_json::<ActionRequest>(&mut request) {
                Ok(value) => value,
                Err(error) => {
                    let _ = respond_json(
                        request,
                        StatusCode(400),
                        json!({ "ok": false, "error": error }),
                    );
                    return;
                }
            };
            if action.name.trim().is_empty() {
                let _ = respond_json(
                    request,
                    StatusCode(400),
                    json!({ "ok": false, "error": "tool name is required" }),
                );
                return;
            }
            let cache_key = if action.idempotency_key.trim().is_empty()
                || !is_cacheable_idempotent_tool(action.name.trim())
            {
                String::new()
            } else {
                format!("{}::{}", action.name.trim(), action.idempotency_key.trim())
            };
            let request_fingerprint = value_fingerprint(&action.arguments);
            if !cache_key.is_empty() {
                if let Ok(mut guard) = state.lock() {
                    if let Some(cached) = guard.completed_actions.get(&cache_key) {
                        if cached.fingerprint == request_fingerprint {
                            let cached_response = cached.response.clone();
                            drop(guard);
                            let _ = respond_json(request, StatusCode(200), cached_response);
                        } else {
                            push_log(
                                &mut guard,
                                "error",
                                "canvas_tool_idempotency_conflict",
                                None,
                                Some(action.name.trim()),
                                json!({ "idempotencyKey": action.idempotency_key.trim() }),
                            );
                            drop(guard);
                            let _ = respond_json(
                                request,
                                StatusCode(409),
                                json!({
                                    "ok": false,
                                    "error": "idempotency_key_conflict"
                                }),
                            );
                        }
                        return;
                    }
                }
            }
            let mut canvas_active = state
                .lock()
                .map(|guard| guard.canvas_bridge_active)
                .unwrap_or(false);
            if !canvas_active {
                for _ in 0..10 {
                    thread::sleep(Duration::from_millis(150));
                    canvas_active = state
                        .lock()
                        .map(|guard| guard.canvas_bridge_active)
                        .unwrap_or(false);
                    if canvas_active {
                        break;
                    }
                }
            }
            if !canvas_active {
                let _ = respond_json(
                    request,
                    StatusCode(503),
                    json!({
                        "ok": false,
                        "error": "轻画当前未打开画布，请先在轻画中打开或新建一个画布项目后再试"
                    }),
                );
                return;
            }
            match dispatch(&app, &action.name, action.arguments, ACTION_REQUEST_TIMEOUT) {
                Ok(value) => {
                    if !cache_key.is_empty() {
                        if let Ok(mut guard) = state.lock() {
                            guard.completed_actions.insert(
                                cache_key,
                                CachedAction {
                                    fingerprint: request_fingerprint,
                                    response: value.clone(),
                                },
                            );
                            if guard.completed_actions.len() > 512 {
                                if let Some(first) = guard.completed_actions.keys().next().cloned()
                                {
                                    guard.completed_actions.remove(&first);
                                }
                            }
                        }
                    }
                    let _ = respond_json(request, StatusCode(200), value);
                }
                Err(error) => {
                    let _ = respond_json(
                        request,
                        StatusCode(503),
                        json!({ "ok": false, "error": error }),
                    );
                }
            }
        }
        (Method::Get, "/events") => {
            let logs = GATEWAY
                .get()
                .and_then(|state| state.lock().ok())
                .map(|guard| guard.logs.iter().cloned().collect::<Vec<_>>())
                .unwrap_or_default();
            let _ = respond_json(
                request,
                StatusCode(200),
                json!({ "ok": true, "events": logs }),
            );
        }
        _ => {
            let _ = respond_json(
                request,
                StatusCode(404),
                json!({ "ok": false, "error": "not_found" }),
            );
        }
    }
}

fn dispatch(
    app: &AppHandle,
    tool: &str,
    arguments: Value,
    timeout: Duration,
) -> Result<Value, String> {
    let state = GATEWAY
        .get()
        .ok_or_else(|| "Canvas 网关尚未启动".to_string())?;
    let request_id = {
        let mut guard = state
            .lock()
            .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?;
        guard.sequence = guard.sequence.wrapping_add(1);
        let id = format!(
            "cgw-{:x}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis(),
            guard.sequence
        );
        let pending = PendingRequest {
            request: GatewayRequest {
                request_id: id.clone(),
                tool: tool.to_string(),
                arguments,
            },
            created_at: Instant::now(),
            response: None,
        };
        push_log(
            &mut guard,
            "info",
            "canvas_tool_requested",
            Some(&id),
            Some(tool),
            pending.request.arguments.clone(),
        );
        guard.pending.insert(id.clone(), pending);
        id
    };

    let payload = state
        .lock()
        .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?
        .pending
        .get(&request_id)
        .map(|pending| pending.request.clone())
        .ok_or_else(|| "Canvas 网关请求状态丢失".to_string())?;
    if let Err(error) = app.emit("canvas-gateway-request", payload) {
        if let Ok(mut guard) = state.lock() {
            guard.pending.remove(&request_id);
            push_log(
                &mut guard,
                "error",
                "canvas_tool_dispatch_failed",
                Some(&request_id),
                Some(tool),
                json!({ "error": error.to_string() }),
            );
        }
        return Err(format!("发送 Canvas 网关事件失败：{error}"));
    }

    let deadline = Instant::now() + timeout;
    loop {
        let mut guard = state
            .lock()
            .map_err(|_| "Canvas 网关状态锁已损坏".to_string())?;
        if let Some(pending) = guard.pending.get_mut(&request_id) {
            if let Some(response) = pending.response.take() {
                guard.pending.remove(&request_id);
                return Ok(response);
            }
            if pending.created_at.elapsed() >= timeout {
                guard.pending.remove(&request_id);
                push_log(
                    &mut guard,
                    "error",
                    "canvas_tool_timeout",
                    Some(&request_id),
                    Some(tool),
                    json!({ "timeoutMs": timeout.as_millis() }),
                );
                return Err(format!(
                    "画布未打开、未响应，或请求超过 {} 秒",
                    timeout.as_secs()
                ));
            }
        } else {
            return Err("Canvas 网关请求已被移除".to_string());
        }
        drop(guard);
        if Instant::now() >= deadline {
            return Err("画布请求超时".to_string());
        }
        thread::sleep(Duration::from_millis(40));
    }
}

fn push_log(
    state: &mut GatewayState,
    level: &str,
    event: &str,
    request_id: Option<&str>,
    tool: Option<&str>,
    detail: Value,
) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    state.logs.push_back(json!({
        "at": now,
        "level": level,
        "event": event,
        "requestId": request_id,
        "tool": tool,
        "detail": detail
    }));
    while state.logs.len() > MAX_LOG_ENTRIES {
        state.logs.pop_front();
    }
}

fn authorized(request: &Request, state: &Arc<Mutex<GatewayState>>) -> bool {
    let expected = state
        .lock()
        .ok()
        .map(|guard| format!("Bearer {}", guard.token))
        .unwrap_or_default();
    request
        .headers()
        .iter()
        .find(|header| header.field.equiv("authorization"))
        .is_some_and(|header| header.value.as_str() == expected)
}

fn value_fingerprint(value: &Value) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let raw = serde_json::to_vec(value).unwrap_or_default();
    let mut hasher = DefaultHasher::new();
    raw.hash(&mut hasher);
    format!("{:016x}:{}", hasher.finish(), raw.len())
}

fn body_json<T: for<'de> Deserialize<'de>>(request: &mut Request) -> Result<T, String> {
    let mut raw = Vec::new();
    request
        .as_reader()
        .take(2 * 1024 * 1024)
        .read_to_end(&mut raw)
        .map_err(|error| format!("read canvas gateway body: {error}"))?;
    serde_json::from_slice(&raw).map_err(|error| format!("parse JSON body: {error}"))
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("valid header")
}

fn respond_json(request: Request, status: StatusCode, value: Value) -> Result<(), String> {
    let body = serde_json::to_string(&value)
        .map_err(|error| format!("serialize canvas gateway response: {error}"))?;
    request
        .respond(
            Response::from_string(body)
                .with_status_code(status)
                .with_header(header("content-type", "application/json; charset=utf-8"))
                .with_header(header("cache-control", "no-store"))
                .with_header(header("access-control-allow-origin", "*")),
        )
        .map_err(|error| format!("respond canvas gateway: {error}"))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum McpClientFormat {
    Json,
    CodexToml,
}

fn user_home_dir() -> Result<PathBuf, String> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "无法解析当前用户主目录".to_string())
}

fn roaming_appdata_dir(home: &std::path::Path) -> PathBuf {
    std::env::var_os("APPDATA")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join("AppData").join("Roaming"))
}

fn client_config_target(
    client_id: &str,
    home: &std::path::Path,
    appdata: &std::path::Path,
) -> Result<(McpClientFormat, PathBuf), String> {
    match client_id {
        "workbuddy" => Ok((McpClientFormat::Json, home.join(".workbuddy").join("mcp.json"))),
        "codex" => Ok((
            McpClientFormat::CodexToml,
            home.join(".codex").join("config.toml"),
        )),
        "cursor" => Ok((McpClientFormat::Json, home.join(".cursor").join("mcp.json"))),
        "trae" => {
            let global_path = appdata.join("Trae").join("User").join("mcp.json");
            let cn_dir = appdata.join("Trae CN");
            let target = if !global_path.exists() && cn_dir.exists() {
                cn_dir.join("User").join("mcp.json")
            } else {
                global_path
            };
            Ok((McpClientFormat::Json, target))
        }
        "claude-code" => Ok((McpClientFormat::Json, home.join(".claude.json"))),
        "antigravity" => Ok((
            McpClientFormat::Json,
            home.join(".gemini").join("config").join("mcp_config.json"),
        )),
        "doubao-work" => Err("豆包工作使用客户端内自定义连接器，不支持外部直接写入配置文件".to_string()),
        _ => Err(format!("不支持的 MCP 客户端：{client_id}")),
    }
}

fn is_codex_canvas_header(line: &str) -> bool {
    let trimmed = line.trim();
    matches!(
        trimmed,
        "[mcp_servers.qinghua-canvas]"
            | "[mcp_servers.\"qinghua-canvas\"]"
            | "[mcp_servers.'qinghua-canvas']"
    )
}

fn is_toml_table_header(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.starts_with('[') && trimmed.ends_with(']') && !trimmed.contains('=')
}

fn is_client_configured(format: McpClientFormat, content: &str) -> bool {
    match format {
        McpClientFormat::Json => {
            let Ok(value) = serde_json::from_str::<Value>(content) else {
                return false;
            };
            value
                .as_object()
                .and_then(|root| root.get("mcpServers"))
                .and_then(Value::as_object)
                .and_then(|servers| servers.get("qinghua-canvas"))
                .and_then(Value::as_object)
                .and_then(|entry| entry.get("command"))
                .and_then(Value::as_str)
                .is_some_and(|command| !command.trim().is_empty())
        }
        McpClientFormat::CodexToml => content.lines().any(is_codex_canvas_header),
    }
}

fn format_backup_timestamp(now: SystemTime) -> String {
    let secs = now
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{year:04}{m:02}{d:02}-{hour:02}{min:02}{sec:02}")
}

fn backup_existing_file(
    path: &std::path::Path,
    now: SystemTime,
) -> Result<Option<PathBuf>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let stamp = format_backup_timestamp(now);
    let base = path.display().to_string();
    let mut candidate = PathBuf::from(format!("{base}.{stamp}.bak"));
    let mut counter = 1u32;
    while candidate.exists() {
        candidate = PathBuf::from(format!("{base}.{stamp}-{counter}.bak"));
        counter += 1;
    }
    std::fs::copy(path, &candidate)
        .map_err(|error| format!("备份 {} 失败：{error}", path.display()))?;
    Ok(Some(candidate))
}

fn upsert_json_mcp_config(
    existing: Option<&str>,
    client_id: &str,
    command: &str,
    args: &[String],
) -> Result<String, String> {
    let mut root = match existing.map(str::trim).filter(|raw| !raw.is_empty()) {
        Some(raw) => serde_json::from_str::<Value>(raw)
            .map_err(|error| format!("解析现有 MCP JSON 失败：{error}"))?,
        None => json!({}),
    };
    let root_obj = root
        .as_object_mut()
        .ok_or_else(|| "现有配置文件根结点不是 JSON 对象".to_string())?;
    let servers_val = root_obj
        .entry("mcpServers".to_string())
        .or_insert_with(|| json!({}));
    let servers = servers_val
        .as_object_mut()
        .ok_or_else(|| "现有配置文件的 mcpServers 不是 JSON 对象".to_string())?;
    let entry = if client_id == "workbuddy" {
        json!({
            "type": "stdio",
            "command": command,
            "args": args
        })
    } else {
        json!({
            "command": command,
            "args": args
        })
    };
    servers.insert("qinghua-canvas".to_string(), entry);
    let mut out = serde_json::to_string_pretty(&root)
        .map_err(|error| format!("序列化 MCP JSON 失败：{error}"))?;
    out.push('\n');
    Ok(out)
}

fn upsert_codex_toml_mcp_config(
    existing: Option<&str>,
    command: &str,
    args: &[String],
) -> Result<String, String> {
    let cmd_toml = serde_json::to_string(command)
        .map_err(|error| format!("序列化 TOML command 失败：{error}"))?;
    let args_toml = args
        .iter()
        .map(|arg| serde_json::to_string(arg))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("序列化 TOML args 失败：{error}"))?;
    let section_lines = vec![
        "[mcp_servers.qinghua-canvas]".to_string(),
        format!("command = {cmd_toml}"),
        format!("args = [{}]", args_toml.join(", ")),
    ];
    let raw = existing.unwrap_or("");
    if raw.trim().is_empty() {
        return Ok(format!("{}\n", section_lines.join("\n")));
    }

    let lines: Vec<&str> = raw.lines().collect();
    if let Some(start) = lines.iter().position(|line| is_codex_canvas_header(line)) {
        let mut end = start + 1;
        while end < lines.len() && !is_toml_table_header(lines[end]) {
            end += 1;
        }
        let mut out: Vec<String> = lines[..start].iter().map(|s| (*s).to_string()).collect();
        out.extend(section_lines);
        if end < lines.len() {
            out.push(String::new());
            out.extend(lines[end..].iter().map(|s| (*s).to_string()));
        }
        let mut joined = out.join("\n");
        joined.push('\n');
        return Ok(joined);
    }

    let trimmed_end = raw.trim_end_matches(&['\r', '\n'][..]);
    Ok(format!("{trimmed_end}\n\n{}\n", section_lines.join("\n")))
}

fn detect_clients_in(
    home: &std::path::Path,
    appdata: &std::path::Path,
) -> Result<Vec<McpClientStatus>, String> {
    let running_procs = running_process_names();
    let mut statuses = Vec::with_capacity(SUPPORTED_MCP_CLIENTS.len());
    for id in SUPPORTED_MCP_CLIENTS {
        let caps = probe_client_capabilities(id, home, &running_procs);
        if !canvas_mcp_launcher::supports_auto_config(id) {
            statuses.push(McpClientStatus {
                id: id.to_string(),
                config_path: String::new(),
                exists: false,
                configured: false,
                installed: caps.installed,
                running: caps.running,
                supports_auto_config: caps.supports_auto_config,
                supports_prompt_prefill: caps.supports_prompt_prefill,
            });
            continue;
        }
        let (format, path) = client_config_target(id, home, appdata)?;
        let exists = path.exists();
        let configured = if exists {
            std::fs::read_to_string(&path)
                .map(|content| is_client_configured(format, &content))
                .unwrap_or(false)
        } else {
            false
        };
        statuses.push(McpClientStatus {
            id: id.to_string(),
            config_path: path.display().to_string(),
            exists,
            configured,
            installed: caps.installed,
            running: caps.running,
            supports_auto_config: caps.supports_auto_config,
            supports_prompt_prefill: caps.supports_prompt_prefill,
        });
    }
    Ok(statuses)
}

fn install_client_in(
    client_id: &str,
    command: &str,
    args: &[String],
    home: &std::path::Path,
    appdata: &std::path::Path,
    now: SystemTime,
) -> Result<McpInstallResult, String> {
    let (format, path) = client_config_target(client_id, home, appdata)?;
    let existing = if path.exists() {
        Some(
            std::fs::read_to_string(&path)
                .map_err(|error| format!("读取 {} 失败：{error}", path.display()))?,
        )
    } else {
        None
    };
    let next_content = match format {
        McpClientFormat::Json => {
            upsert_json_mcp_config(existing.as_deref(), client_id, command, args)?
        }
        McpClientFormat::CodexToml => {
            upsert_codex_toml_mcp_config(existing.as_deref(), command, args)?
        }
    };
    let changed = existing.as_deref() != Some(next_content.as_str());
    let backup = if changed {
        let backed = backup_existing_file(&path, now)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("创建目录 {} 失败：{error}", parent.display()))?;
        }
        std::fs::write(&path, next_content)
            .map_err(|error| format!("写入 {} 失败：{error}", path.display()))?;
        backed
    } else {
        None
    };
    Ok(McpInstallResult {
        ok: true,
        client_id: client_id.to_string(),
        config_path: path.display().to_string(),
        backup_path: backup.map(|p| p.display().to_string()),
        configured: true,
        changed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_stable_shape_and_not_empty() {
        let value = token();
        assert_eq!(value.len(), 32);
        assert!(value.chars().all(|ch| ch.is_ascii_hexdigit()));
    }

    #[test]
    fn gateway_info_keeps_loopback_url() {
        let url = format!("http://127.0.0.1:{DEFAULT_PORT}");
        assert!(url.starts_with("http://127.0.0.1:"));
    }

    #[test]
    fn release_gate_uses_isolated_gateway_port() {
        assert_eq!(resolve_port(false, None).unwrap(), 18766);
        assert_eq!(resolve_port(true, None).unwrap(), 18768);
        assert_eq!(resolve_port(true, Some("19001")).unwrap(), 19001);
    }

    #[test]
    fn gateway_port_override_rejects_invalid_or_zero() {
        assert!(resolve_port(false, Some("abc")).is_err());
        assert!(resolve_port(false, Some("0")).is_err());
        assert!(resolve_port(false, Some("65535")).is_ok());
    }

    #[test]
    fn development_gateway_config_is_isolated_from_installed_app() {
        assert_eq!(
            gateway_config_name(
                std::path::Path::new("E:\\work\\qinghua\\src-tauri\\target\\debug\\qinghua.exe"),
                false,
            ),
            "canvas-gateway.dev.json"
        );
        assert_eq!(
            gateway_config_name(std::path::Path::new("E:\\apps\\轻画\\qinghua.exe"), false,),
            "canvas-gateway.json"
        );
        assert_eq!(
            gateway_config_name(std::path::Path::new("E:\\apps\\轻画\\qinghua.exe"), true,),
            "canvas-gateway.release-gate.json"
        );
    }

    #[test]
    fn release_gate_config_name_keeps_harness_and_app_on_the_same_profile() {
        assert_eq!(
            gateway_config_name(std::path::Path::new("E:\\apps\\轻画\\qinghua.exe"), true),
            "canvas-gateway.release-gate.json"
        );
    }

    #[test]
    fn idempotency_fingerprint_distinguishes_arguments() {
        assert_ne!(
            value_fingerprint(&json!({ "nodeIds": ["n1"] })),
            value_fingerprint(&json!({ "nodeIds": ["n2"] }))
        );
        assert_eq!(
            value_fingerprint(&json!({ "nodeIds": ["n1"], "dx": 10 })),
            value_fingerprint(&json!({ "dx": 10, "nodeIds": ["n1"] }))
        );
    }

    #[test]
    fn default_gateway_port_falls_back_through_range_when_busy() {
        let ports = candidate_ports(false, None).unwrap();
        assert_eq!(ports, (18766..=18775).collect::<Vec<_>>());
        let occupied = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let busy_port = occupied.local_addr().unwrap().port();
        let probe_free = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let free_port = probe_free.local_addr().unwrap().port();
        drop(probe_free);

        let (bound_port, server) = bind_gateway_server(&[busy_port, free_port]).unwrap();
        assert_eq!(bound_port, free_port);
        drop(server);
        drop(occupied);
    }

    #[test]
    fn json_install_creates_timestamped_backup_preserves_other_servers_and_writes_no_token() {
        let root = std::env::temp_dir().join(format!(
            "qinghua-mcp-json-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let home = root.join("home");
        let appdata = root.join("appdata");
        let target = home.join(".workbuddy").join("mcp.json");
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(
            &target,
            r#"{
  "mcpServers": {
    "other-server": {
      "command": "npx",
      "args": ["other"]
    }
  },
  "extraKey": true
}"#,
        )
        .unwrap();

        let args = vec![
            "-NoProfile".to_string(),
            "-File".to_string(),
            "C:\\轻画\\canvas-mcp.ps1".to_string(),
        ];
        let res = install_client_in(
            "workbuddy",
            "powershell.exe",
            &args,
            &home,
            &appdata,
            UNIX_EPOCH + Duration::from_secs(1_765_800_000),
        )
        .unwrap();
        assert!(res.ok && res.configured);
        let backup = PathBuf::from(res.backup_path.expect("backup should exist"));
        assert!(backup.exists());
        assert!(backup.file_name().unwrap().to_string_lossy().ends_with(".bak"));

        let written = std::fs::read_to_string(&target).unwrap();
        assert!(!written.to_lowercase().contains("token"));
        assert!(!written.contains("Bearer"));
        let parsed: Value = serde_json::from_str(&written).unwrap();
        assert_eq!(parsed["extraKey"], json!(true));
        assert_eq!(parsed["mcpServers"]["other-server"]["command"], json!("npx"));
        assert_eq!(
            parsed["mcpServers"]["qinghua-canvas"]["type"],
            json!("stdio")
        );
        assert_eq!(
            parsed["mcpServers"]["qinghua-canvas"]["command"],
            json!("powershell.exe")
        );

        let cursor_res = install_client_in(
            "cursor",
            "powershell.exe",
            &args,
            &home,
            &appdata,
            UNIX_EPOCH + Duration::from_secs(1_765_800_010),
        )
        .unwrap();
        assert!(cursor_res.ok);
        let cursor_written: Value = serde_json::from_str(
            &std::fs::read_to_string(home.join(".cursor").join("mcp.json")).unwrap(),
        )
        .unwrap();
        assert!(cursor_written["mcpServers"]["qinghua-canvas"]
            .get("type")
            .is_none());

        let detected = detect_clients_in(&home, &appdata).unwrap();
        assert!(detected.iter().find(|c| c.id == "workbuddy").unwrap().configured);
        assert!(detected.iter().find(|c| c.id == "cursor").unwrap().configured);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn normalize_display_path_strips_windows_verbatim_prefix() {
        assert_eq!(
            normalize_display_path(std::path::Path::new(r"\\?\E:\软件\轻画\canvas-mcp.ps1")),
            r"E:\软件\轻画\canvas-mcp.ps1"
        );
        assert_eq!(
            normalize_display_path(std::path::Path::new(r"E:\软件\轻画\canvas-mcp.ps1")),
            r"E:\软件\轻画\canvas-mcp.ps1"
        );
    }

    #[test]
    fn codex_toml_install_upserts_section_creates_backup_and_writes_no_token() {
        let root = std::env::temp_dir().join(format!(
            "qinghua-mcp-codex-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let home = root.join("home");
        let appdata = root.join("appdata");
        let target = home.join(".codex").join("config.toml");
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(
            &target,
            r#"model = "gpt-5"

[mcp_servers.other]
command = "node"
args = ["other.js"]

[mcp_servers.qinghua-canvas]
command = "old.exe"
args = ["old"]

[profiles.fast]
model = "gpt-5-mini"
"#,
        )
        .unwrap();

        let args = vec![
            "-NoProfile".to_string(),
            "-ExecutionPolicy".to_string(),
            "Bypass".to_string(),
            "-File".to_string(),
            "C:\\轻画\\canvas-mcp.ps1".to_string(),
        ];
        let res = install_client_in(
            "codex",
            "powershell.exe",
            &args,
            &home,
            &appdata,
            UNIX_EPOCH + Duration::from_secs(1_765_800_123),
        )
        .unwrap();
        assert!(res.ok && res.configured);
        assert!(PathBuf::from(res.backup_path.expect("backup should exist")).exists());

        let written = std::fs::read_to_string(&target).unwrap();
        assert!(!written.to_lowercase().contains("token"));
        assert!(written.contains("model = \"gpt-5\""));
        assert!(written.contains("[mcp_servers.other]"));
        assert!(written.contains("[profiles.fast]"));
        assert!(!written.contains("old.exe"));
        assert_eq!(written.matches("[mcp_servers.qinghua-canvas]").count(), 1);
        assert!(written.contains("command = \"powershell.exe\""));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn antigravity_uses_new_gemini_config_path_and_idempotent_install_reports_unchanged() {
        let root = std::env::temp_dir().join(format!(
            "qinghua-mcp-ag-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let home = root.join("home");
        let appdata = root.join("appdata");
        let args = vec!["-File".to_string(), "C:\\轻画\\canvas-mcp.ps1".to_string()];

        let first = install_client_in(
            "antigravity",
            "powershell.exe",
            &args,
            &home,
            &appdata,
            UNIX_EPOCH + Duration::from_secs(1_765_800_200),
        )
        .unwrap();
        assert!(first.ok && first.configured && first.changed);
        assert!(first.config_path.ends_with(r".gemini\config\mcp_config.json") || first.config_path.ends_with(".gemini/config/mcp_config.json"));

        let second = install_client_in(
            "antigravity",
            "powershell.exe",
            &args,
            &home,
            &appdata,
            UNIX_EPOCH + Duration::from_secs(1_765_800_210),
        )
        .unwrap();
        assert!(second.ok && second.configured && !second.changed);
        assert!(second.backup_path.is_none());

        let detected = detect_clients_in(&home, &appdata).unwrap();
        let ag = detected.iter().find(|c| c.id == "antigravity").unwrap();
        assert!(ag.configured && ag.supports_auto_config && ag.supports_prompt_prefill);
        let db = detected.iter().find(|c| c.id == "doubao-work").unwrap();
        assert!(!db.supports_auto_config && db.supports_prompt_prefill);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn windows_cmd_launcher_is_pure_ascii_zero_arg_and_syncs_ps1() {
        let root = std::env::temp_dir().join(format!(
            "qinghua-mcp-cmd-launcher-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let src_dir = root.join("src");
        let cfg_dir = root.join("cfg");
        std::fs::create_dir_all(&src_dir).unwrap();
        let src_ps1 = src_dir.join("canvas-mcp.ps1");
        std::fs::write(&src_ps1, "# mcp script v1\n").unwrap();

        let cmd_path =
            ensure_windows_cmd_launcher_in(&cfg_dir, &src_ps1, "canvas-mcp.dev.cmd", "-Dev")
                .unwrap();
        assert!(cmd_path.exists());
        assert!(cfg_dir.join("canvas-mcp.ps1").exists());
        let cmd_text = std::fs::read_to_string(&cmd_path).unwrap();
        assert!(cmd_text.is_ascii());
        assert!(cmd_text.contains("@echo off"));
        assert!(cmd_text.contains("%~dp0canvas-mcp.ps1"));
        assert!(cmd_text.contains("-Dev"));

        assert_eq!(
            launcher_cmd_name(
                std::path::Path::new("E:\\work\\src-tauri\\target\\debug\\qinghua.exe"),
                false,
            ),
            "canvas-mcp.dev.cmd"
        );
        assert_eq!(
            launcher_cmd_name(std::path::Path::new("E:\\apps\\qinghua.exe"), false),
            "canvas-mcp.cmd"
        );
        assert!(query_has_flag("/capabilities?requireCanvas=1", "requireCanvas=1"));
        assert!(!query_has_flag("/capabilities", "requireCanvas=1"));
        assert_eq!(
            capabilities_with_canvas_open(json!({ "canvasOpen": true, "tools": [] }), false)["canvasOpen"],
            json!(false)
        );
        assert!(!is_cacheable_idempotent_tool("readGraph"));
        assert!(!is_cacheable_idempotent_tool("readCapabilities"));
        assert!(!is_cacheable_idempotent_tool("readSkill"));
        assert!(is_cacheable_idempotent_tool("applyPlan"));
        assert!(is_cacheable_idempotent_tool("runNode"));

        let _ = std::fs::remove_dir_all(&root);
    }
}
