use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PixelRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl PixelRect {
    pub fn width(self) -> i32 {
        (self.right - self.left).max(0)
    }

    pub fn height(self) -> i32 {
        (self.bottom - self.top).max(0)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FrameInsets {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// 按黄金比例（左 ~66% 轻画画布 + 右 ~34% 外部 Agent）切分所在显示器的工作区。
pub fn compute_split_rects(work: PixelRect) -> (PixelRect, PixelRect) {
    let work_w = work.width();
    if work_w <= 0 || work.height() <= 0 {
        return (work, work);
    }
    let right_w = if work_w < 900 {
        work_w / 2
    } else {
        let preferred = ((work_w as f64) * 0.34).round() as i32;
        let min_right = 440.min(work_w / 2);
        let max_right = ((work_w as f64) * 0.46).round() as i32;
        preferred.clamp(min_right, max_right.max(min_right))
    };
    let split_x = work.right - right_w;
    let left_rect = PixelRect {
        left: work.left,
        top: work.top,
        right: split_x,
        bottom: work.bottom,
    };
    let right_rect = PixelRect {
        left: split_x,
        top: work.top,
        right: work.right,
        bottom: work.bottom,
    };
    (left_rect, right_rect)
}

/// 若外部窗口受自身最小宽度限制被系统撑宽，重算贴齐工作区右侧与轻画左边界的防重叠矩形。
pub fn reconcile_rects_for_actual_right(
    work: PixelRect,
    target_right: PixelRect,
    actual_right_visible: PixelRect,
) -> Option<(PixelRect, PixelRect)> {
    let work_w = work.width();
    let actual_w = actual_right_visible.width();
    if work_w <= 0 || actual_w <= target_right.width() + 4 {
        return None;
    }
    let max_allowed_right = ((work_w as f64) * 0.58).round() as i32;
    let clamped_w = actual_w.min(max_allowed_right);
    let split_x = (work.right - clamped_w).max(work.left + 320);
    let adjusted_left = PixelRect {
        left: work.left,
        top: work.top,
        right: split_x,
        bottom: work.bottom,
    };
    let adjusted_right = PixelRect {
        left: split_x,
        top: work.top,
        right: work.right,
        bottom: work.bottom,
    };
    Some((adjusted_left, adjusted_right))
}

/// 根据 DWM 隐形阴影外扩量反推传给 SetWindowPos 的窗口外框坐标。
pub fn expand_visible_rect_for_insets(visible: PixelRect, insets: FrameInsets) -> PixelRect {
    PixelRect {
        left: visible.left - insets.left,
        top: visible.top - insets.top,
        right: visible.right + insets.right,
        bottom: visible.bottom + insets.bottom,
    }
}

/// 判断窗口标题是否属于应跳过的同进程附属/浏览器窗口（如豆包工作内置的「豆包工作浏览器」）。
pub fn should_ignore_window_title(client_id: &str, title: &str) -> bool {
    if client_id == "doubao-work" {
        let trimmed = title.trim();
        return trimmed == "新标签页"
            || trimmed.contains("豆包工作浏览器")
            || trimmed.ends_with("- 新标签页");
    }
    false
}

/// 判断窗口标题是否命中目标客户端主工作区（同进程多窗时优先选中聊天主窗）。
pub fn is_preferred_window_title(client_id: &str, title: &str) -> bool {
    if client_id == "doubao-work" {
        let trimmed = title.trim();
        return trimmed == "豆包工作"
            || (trimmed.contains("豆包工作") && !trimmed.contains("豆包工作浏览器"));
    }
    false
}

/// 唤醒外部客户端后在后台线程自动排布为「左 2/3 轻画 + 右 1/3 外部软件」（兼容 Win10/Win11）。
pub fn arrange_split_screen_async(app: &AppHandle, client_id: &str) {
    #[cfg(windows)]
    {
        let Some(main_window) = app.get_webview_window("main") else {
            return;
        };
        let Ok(raw_hwnd) = main_window.hwnd() else {
            return;
        };
        let qinghua_hwnd = raw_hwnd.0 as isize;
        if qinghua_hwnd == 0 {
            return;
        }
        let target_client = client_id.to_string();
        std::thread::spawn(move || {
            win32_split::tile_windows(qinghua_hwnd, &target_client);
        });
    }
    #[cfg(not(windows))]
    {
        let _ = (app, client_id);
    }
}

#[cfg(windows)]
mod win32_split {
    use super::*;
    use crate::canvas_mcp_launcher::process_names_for_client;
    use std::collections::HashMap;
    use std::ffi::c_void;

    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const SW_RESTORE: i32 = 9;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const GW_OWNER: u32 = 4;
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: isize = -1;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    impl From<Rect> for PixelRect {
        fn from(r: Rect) -> Self {
            PixelRect {
                left: r.left,
                top: r.top,
                right: r.right,
                bottom: r.bottom,
            }
        }
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn MonitorFromWindow(hwnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(hmonitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
        fn ShowWindow(hwnd: *mut c_void, n_cmd_show: i32) -> i32;
        fn IsZoomed(hwnd: *mut c_void) -> i32;
        fn IsIconic(hwnd: *mut c_void) -> i32;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        fn GetWindow(hwnd: *mut c_void, u_cmd: u32) -> *mut c_void;
        fn GetWindowLongW(hwnd: *mut c_void, n_index: i32) -> i32;
        fn GetWindowTextW(hwnd: *mut c_void, lp_string: *mut u16, n_max_count: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
        fn GetForegroundWindow() -> *mut c_void;
        fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
        fn EnumWindows(
            lp_enum_func: unsafe extern "system" fn(*mut c_void, isize) -> i32,
            lparam: isize,
        ) -> i32;
    }

    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *mut c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    fn monitor_work_area(hwnd: *mut c_void) -> Option<PixelRect> {
        let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
        if monitor.is_null() {
            return None;
        }
        let mut info = MonitorInfo {
            cb_size: std::mem::size_of::<MonitorInfo>() as u32,
            rc_monitor: Rect::default(),
            rc_work: Rect::default(),
            dw_flags: 0,
        };
        let ok = unsafe { GetMonitorInfoW(monitor, &mut info) };
        if ok != 0 {
            Some(info.rc_work.into())
        } else {
            None
        }
    }

    fn visible_bounds(hwnd: *mut c_void) -> Option<(PixelRect, FrameInsets)> {
        let mut win_rect = Rect::default();
        if unsafe { GetWindowRect(hwnd, &mut win_rect) } == 0 {
            return None;
        }
        let mut ext_rect = win_rect;
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                (&mut ext_rect as *mut Rect).cast::<c_void>(),
                std::mem::size_of::<Rect>() as u32,
            )
        };
        if hr == 0 {
            let insets = FrameInsets {
                left: (ext_rect.left - win_rect.left).clamp(0, 24),
                top: (ext_rect.top - win_rect.top).clamp(0, 24),
                right: (win_rect.right - ext_rect.right).clamp(0, 24),
                bottom: (win_rect.bottom - ext_rect.bottom).clamp(0, 24),
            };
            Some((ext_rect.into(), insets))
        } else {
            Some((win_rect.into(), FrameInsets::default()))
        }
    }

    fn is_window_cloaked(hwnd: *mut c_void) -> bool {
        let mut cloaked: u32 = 0;
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                (&mut cloaked as *mut u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            )
        };
        hr == 0 && cloaked != 0
    }

    fn restore_if_needed(hwnd: *mut c_void) {
        let zoomed = unsafe { IsZoomed(hwnd) != 0 };
        let iconic = unsafe { IsIconic(hwnd) != 0 };
        if zoomed || iconic {
            unsafe {
                ShowWindow(hwnd, SW_RESTORE);
            }
            std::thread::sleep(Duration::from_millis(45));
        }
    }

    fn apply_visible_rect(hwnd: *mut c_void, target: PixelRect) -> bool {
        restore_if_needed(hwnd);
        let insets = visible_bounds(hwnd).map(|(_, i)| i).unwrap_or_default();
        let outer = expand_visible_rect_for_insets(target, insets);
        let ok = unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                outer.left,
                outer.top,
                outer.width(),
                outer.height(),
                SWP_NOZORDER | SWP_NOACTIVATE,
            ) != 0
        };
        if !ok {
            return false;
        }
        // 解除最大化后首帧可能尚未有 DWM 阴影外扩量，立即复测一次并消除 1~7px 细缝。
        if let Some((actual_vis, next_insets)) = visible_bounds(hwnd) {
            let drift = (actual_vis.left - target.left).abs()
                + (actual_vis.top - target.top).abs()
                + (actual_vis.right - target.right).abs()
                + (actual_vis.bottom - target.bottom).abs();
            if drift > 2 && next_insets != insets {
                let refined = expand_visible_rect_for_insets(target, next_insets);
                unsafe {
                    SetWindowPos(
                        hwnd,
                        std::ptr::null_mut(),
                        refined.left,
                        refined.top,
                        refined.width(),
                        refined.height(),
                        SWP_NOZORDER | SWP_NOACTIVATE,
                    );
                }
            }
        }
        true
    }

    fn pid_exe_map() -> HashMap<u32, String> {
        let mut map = HashMap::new();
        let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snapshot.is_null() || (snapshot as isize) == INVALID_HANDLE_VALUE {
            return map;
        }
        let mut entry = ProcessEntry32W {
            dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
            cnt_usage: 0,
            th32_process_id: 0,
            th32_default_heap_id: 0,
            th32_module_id: 0,
            cnt_threads: 0,
            th32_parent_process_id: 0,
            pc_pri_class_base: 0,
            dw_flags: 0,
            sz_exe_file: [0u16; 260],
        };
        let mut ok = unsafe { Process32FirstW(snapshot, &mut entry) };
        while ok != 0 {
            let len = entry
                .sz_exe_file
                .iter()
                .position(|&ch| ch == 0)
                .unwrap_or(entry.sz_exe_file.len());
            let name = String::from_utf16_lossy(&entry.sz_exe_file[..len]).to_ascii_lowercase();
            if !name.is_empty() {
                map.insert(entry.th32_process_id, name);
            }
            ok = unsafe { Process32NextW(snapshot, &mut entry) };
        }
        unsafe {
            CloseHandle(snapshot);
        }
        map
    }

    fn window_title(hwnd: *mut c_void) -> String {
        let mut buf = [0u16; 256];
        let len = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..(len as usize).min(buf.len())])
    }

    struct EnumSearchState<'a> {
        client_id: &'a str,
        wanted_names: &'a [&'a str],
        pid_map: &'a HashMap<u32, String>,
        exclude_pid: u32,
        foreground: *mut c_void,
        best_foreground: Option<*mut c_void>,
        best_preferred: Option<*mut c_void>,
        best_visible: Option<*mut c_void>,
        best_minimized: Option<*mut c_void>,
    }

    unsafe extern "system" fn enum_window_proc(hwnd: *mut c_void, lparam: isize) -> i32 {
        let state = unsafe { &mut *(lparam as *mut EnumSearchState<'_>) };
        if unsafe { IsWindowVisible(hwnd) } == 0 {
            return 1;
        }
        if !unsafe { GetWindow(hwnd, GW_OWNER) }.is_null() {
            return 1;
        }
        let ex_style = unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32;
        if (ex_style & WS_EX_TOOLWINDOW) != 0 {
            return 1;
        }
        if is_window_cloaked(hwnd) {
            return 1;
        }

        let mut pid: u32 = 0;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        if pid == 0 || pid == state.exclude_pid {
            return 1;
        }
        let Some(exe_name) = state.pid_map.get(&pid) else {
            return 1;
        };
        if !state.wanted_names.iter().any(|wanted| exe_name == wanted) {
            return 1;
        }

        let title = window_title(hwnd);
        if should_ignore_window_title(state.client_id, &title) {
            return 1;
        }

        let iconic = unsafe { IsIconic(hwnd) != 0 };
        if iconic {
            if state.best_minimized.is_none() || is_preferred_window_title(state.client_id, &title) {
                state.best_minimized = Some(hwnd);
            }
            return 1;
        }

        let Some((rect, _)) = visible_bounds(hwnd) else {
            return 1;
        };
        if rect.width() < 360 || rect.height() < 280 {
            return 1;
        }

        if hwnd == state.foreground {
            state.best_foreground = Some(hwnd);
            return 0;
        }
        if is_preferred_window_title(state.client_id, &title) && state.best_preferred.is_none() {
            state.best_preferred = Some(hwnd);
        }
        if state.best_visible.is_none() {
            state.best_visible = Some(hwnd);
        }
        1
    }

    fn find_target_window(client_id: &str) -> Option<*mut c_void> {
        let wanted_names = process_names_for_client(client_id);
        if wanted_names.is_empty() {
            return None;
        }
        let pid_map = pid_exe_map();
        let mut state = EnumSearchState {
            client_id,
            wanted_names,
            pid_map: &pid_map,
            exclude_pid: std::process::id(),
            foreground: unsafe { GetForegroundWindow() },
            best_foreground: None,
            best_preferred: None,
            best_visible: None,
            best_minimized: None,
        };
        unsafe {
            EnumWindows(
                enum_window_proc,
                (&mut state as *mut EnumSearchState<'_>) as isize,
            );
        }
        state
            .best_foreground
            .or(state.best_preferred)
            .or(state.best_visible)
            .or(state.best_minimized)
    }

    pub fn tile_windows(qinghua_hwnd_raw: isize, client_id: &str) {
        let qinghua_hwnd = qinghua_hwnd_raw as *mut c_void;
        let Some(work) = monitor_work_area(qinghua_hwnd) else {
            return;
        };
        let (left_rect, right_rect) = compute_split_rects(work);

        // 先让轻画立刻贴左占 2/3，让出右侧空间
        let _ = apply_visible_rect(qinghua_hwnd, left_rect);

        // 后台轮询等待外部软件主窗口出现（覆盖已运行切换与较慢的 Chromium 冷启动）
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut external_hwnd: Option<*mut c_void> = None;
        while Instant::now() < deadline {
            if let Some(found) = find_target_window(client_id) {
                external_hwnd = Some(found);
                break;
            }
            std::thread::sleep(Duration::from_millis(140));
        }

        let Some(ext_hwnd) = external_hwnd else {
            return;
        };

        // 稍作短暂稳态缓冲（防止冷启动首帧立刻自改尺寸），再把外部窗口贴右占 1/3
        std::thread::sleep(Duration::from_millis(120));
        let mut final_right = right_rect;
        if apply_visible_rect(ext_hwnd, right_rect) {
            if let Some((actual_right, _)) = visible_bounds(ext_hwnd) {
                if let Some((adj_left, adj_right)) =
                    reconcile_rects_for_actual_right(work, right_rect, actual_right)
                {
                    final_right = adj_right;
                    let _ = apply_visible_rect(ext_hwnd, adj_right);
                    let _ = apply_visible_rect(qinghua_hwnd, adj_left);
                }
            }
            // 部分 Chromium 客户端冷启动首帧后会按上次记忆自动恢复最大化（show_state=3），复查并二次贴右
            std::thread::sleep(Duration::from_millis(220));
            if unsafe { IsZoomed(ext_hwnd) != 0 } {
                let _ = apply_visible_rect(ext_hwnd, final_right);
            }
            unsafe {
                SetForegroundWindow(ext_hwnd);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_1920_and_2560_work_area_into_two_thirds_and_one_third() {
        let (left, right) = compute_split_rects(PixelRect {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1032,
        });
        assert_eq!(left.left, 0);
        assert_eq!(left.right, right.left);
        assert_eq!(right.right, 1920);
        assert_eq!(left.height(), 1032);
        assert_eq!(right.height(), 1032);
        assert_eq!(left.width(), 1267);
        assert_eq!(right.width(), 653);

        let (left_2k, right_2k) = compute_split_rects(PixelRect {
            left: 1920,
            top: 0,
            right: 4480,
            bottom: 1392,
        });
        assert_eq!(left_2k.left, 1920);
        assert_eq!(left_2k.right, right_2k.left);
        assert_eq!(right_2k.right, 4480);
        assert_eq!(right_2k.width(), 870);
    }

    #[test]
    fn reconciles_left_width_when_external_window_enforces_larger_min_width() {
        let work = PixelRect {
            left: 0,
            top: 0,
            right: 1440,
            bottom: 860,
        };
        let (_left, right) = compute_split_rects(work);
        assert_eq!(right.width(), 490);

        let oversized_actual = PixelRect {
            left: right.left,
            top: 0,
            right: right.left + 620,
            bottom: 860,
        };
        let (adj_left, adj_right) =
            reconcile_rects_for_actual_right(work, right, oversized_actual).unwrap();
        assert_eq!(adj_right.width(), 620);
        assert_eq!(adj_right.right, 1440);
        assert_eq!(adj_left.right, adj_right.left);
        assert_eq!(adj_left.width(), 820);
    }

    #[test]
    fn expands_visible_rect_by_dwm_frame_insets() {
        let outer = expand_visible_rect_for_insets(
            PixelRect {
                left: 100,
                top: 0,
                right: 1000,
                bottom: 800,
            },
            FrameInsets {
                left: 7,
                top: 0,
                right: 7,
                bottom: 7,
            },
        );
        assert_eq!(
            outer,
            PixelRect {
                left: 93,
                top: 0,
                right: 1007,
                bottom: 807,
            }
        );
    }

    #[test]
    fn filters_doubao_browser_windows_and_prefers_workspace_window() {
        assert!(should_ignore_window_title("doubao-work", "新标签页"));
        assert!(should_ignore_window_title(
            "doubao-work",
            "新标签页 - 豆包工作浏览器"
        ));
        assert!(!should_ignore_window_title("doubao-work", "豆包工作"));
        assert!(!should_ignore_window_title("workbuddy", "新标签页"));

        assert!(is_preferred_window_title("doubao-work", "豆包工作"));
        assert!(!is_preferred_window_title(
            "doubao-work",
            "新标签页 - 豆包工作浏览器"
        ));
        assert!(!is_preferred_window_title("workbuddy", "豆包工作"));
    }
}
