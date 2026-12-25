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
    split_rects_for_x(work, split_x)
}

/// 按给定中缝横坐标生成左/右满高贴边分屏矩形。
pub fn split_rects_for_x(work: PixelRect, split_x: i32) -> (PixelRect, PixelRect) {
    let clamped = split_x.clamp(work.left, work.right);
    let left_rect = PixelRect {
        left: work.left,
        top: work.top,
        right: clamped,
        bottom: work.bottom,
    };
    let right_rect = PixelRect {
        left: clamped,
        top: work.top,
        right: work.right,
        bottom: work.bottom,
    };
    (left_rect, right_rect)
}

/// 约束拖拽中缝横坐标，保证左右两窗各自满足最小宽度。
pub fn clamp_split_x(work: PixelRect, candidate_x: i32, min_left: i32, min_right: i32) -> i32 {
    let work_w = work.width();
    if work_w <= 0 {
        return work.left;
    }
    let safe_left = min_left.max(240);
    let safe_right = min_right.max(240);
    if safe_left + safe_right >= work_w {
        return work.left + work_w / 2;
    }
    let lo = work.left + safe_left;
    let hi = work.right - safe_right;
    candidate_x.clamp(lo, hi)
}

/// 判断左右两窗是否仍处于贴边左右分屏态（用户若拖走任意一窗则自动解除联动）。
pub fn is_still_split_docked(work: PixelRect, left_vis: PixelRect, right_vis: PixelRect) -> bool {
    let edge_tol = 32;
    let bottom_tol = 56;
    (left_vis.left - work.left).abs() <= edge_tol
        && (right_vis.right - work.right).abs() <= edge_tol
        && (left_vis.top - work.top).abs() <= edge_tol
        && (right_vis.top - work.top).abs() <= edge_tol
        && (left_vis.bottom - work.bottom).abs() <= bottom_tol
        && (right_vis.bottom - work.bottom).abs() <= bottom_tol
        && left_vis.width() >= 280
        && right_vis.width() >= 280
}

/// 检测用户是否直接拖拽了任意一窗的内侧边框来改分屏比例；返回 `(新中缝 x, 是否左窗主导)`。
pub fn detect_coupled_edge_change(
    work: PixelRect,
    last_split_x: i32,
    left_vis: PixelRect,
    right_vis: PixelRect,
) -> Option<(i32, bool)> {
    if !is_still_split_docked(work, left_vis, right_vis) {
        return None;
    }
    let left_delta = (left_vis.right - last_split_x).abs();
    let right_delta = (right_vis.left - last_split_x).abs();
    if left_delta >= 4 && right_delta < 4 {
        return Some((left_vis.right, true));
    }
    if right_delta >= 4 && left_delta < 4 {
        return Some((right_vis.left, false));
    }
    None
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
    Some(split_rects_for_x(work, split_x))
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

/// 唤醒外部客户端后在后台线程自动排布为「左 2/3 轻画 + 右 1/3 外部软件」并挂载可拖动中缝分栏（兼容 Win10/Win11）。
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
    use std::sync::atomic::{AtomicIsize, AtomicU64, Ordering};
    use std::sync::OnceLock;

    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const SW_HIDE: i32 = 0;
    const SW_SHOWNOACTIVATE: i32 = 4;
    const SW_RESTORE: i32 = 9;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const GW_OWNER: u32 = 4;
    const GWL_EXSTYLE: i32 = -20;
    const GWLP_USERDATA: i32 = -21;
    const WS_POPUP: u32 = 0x8000_0000;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_LAYERED: u32 = 0x0008_0000;
    const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
    const LWA_ALPHA: u32 = 0x0000_0002;
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: isize = -1;

    const WM_DESTROY: u32 = 0x0002;
    const WM_PAINT: u32 = 0x000F;
    const WM_CLOSE: u32 = 0x0010;
    const WM_MOUSEACTIVATE: u32 = 0x0021;
    const WM_TIMER: u32 = 0x0113;
    const WM_MOUSEMOVE: u32 = 0x0200;
    const WM_LBUTTONDOWN: u32 = 0x0201;
    const WM_LBUTTONUP: u32 = 0x0202;
    const WM_CAPTURECHANGED: u32 = 0x0215;
    const WM_MOUSELEAVE: u32 = 0x02A3;
    const MA_NOACTIVATE: isize = 3;
    const TME_LEAVE: u32 = 0x0000_0002;
    const IDC_SIZEWE: usize = 32644;
    const PS_SOLID: i32 = 0;
    const SPLITTER_WIDTH: i32 = 10;
    const TIMER_ID_SYNC: usize = 1;
    const IDLE_ALPHA: u8 = 1;
    const HOVER_ALPHA: u8 = 215;
    const DRAG_ALPHA: u8 = 235;

    static SESSION_GEN: AtomicU64 = AtomicU64::new(0);
    static ACTIVE_SPLITTER_HWND: AtomicIsize = AtomicIsize::new(0);
    static CLASS_REGISTERED: OnceLock<bool> = OnceLock::new();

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
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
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

    #[repr(C)]
    struct WndClassExW {
        cb_size: u32,
        style: u32,
        lpfn_wnd_proc: unsafe extern "system" fn(*mut c_void, u32, usize, isize) -> isize,
        cb_cls_extra: i32,
        cb_wnd_extra: i32,
        h_instance: *mut c_void,
        h_icon: *mut c_void,
        h_cursor: *mut c_void,
        hbr_background: *mut c_void,
        lpsz_menu_name: *const u16,
        lpsz_class_name: *const u16,
        h_icon_sm: *mut c_void,
    }

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
        lprivate: u32,
    }

    #[repr(C)]
    struct PaintStruct {
        hdc: *mut c_void,
        f_erase: i32,
        rc_paint: Rect,
        f_restore: i32,
        f_inc_update: i32,
        rgb_reserved: [u8; 32],
    }

    #[repr(C)]
    struct TrackMouseEventStruct {
        cb_size: u32,
        dw_flags: u32,
        hwnd_track: *mut c_void,
        dw_hover_time: u32,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn MonitorFromWindow(hwnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(hmonitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn GetClientRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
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
        fn IsWindow(hwnd: *mut c_void) -> i32;
        fn IsZoomed(hwnd: *mut c_void) -> i32;
        fn IsIconic(hwnd: *mut c_void) -> i32;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        fn GetWindow(hwnd: *mut c_void, u_cmd: u32) -> *mut c_void;
        fn GetWindowLongW(hwnd: *mut c_void, n_index: i32) -> i32;
        fn GetWindowLongPtrW(hwnd: *mut c_void, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: *mut c_void, n_index: i32, dw_new_long: isize) -> isize;
        fn GetWindowTextW(hwnd: *mut c_void, lp_string: *mut u16, n_max_count: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
        fn GetForegroundWindow() -> *mut c_void;
        fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
        fn EnumWindows(
            lp_enum_func: unsafe extern "system" fn(*mut c_void, isize) -> i32,
            lparam: isize,
        ) -> i32;
        fn RegisterClassExW(lpwcx: *const WndClassExW) -> u16;
        fn CreateWindowExW(
            dw_ex_style: u32,
            lp_class_name: *const u16,
            lp_window_name: *const u16,
            dw_style: u32,
            x: i32,
            y: i32,
            n_width: i32,
            n_height: i32,
            hwnd_parent: *mut c_void,
            h_menu: *mut c_void,
            h_instance: *mut c_void,
            lp_param: *mut c_void,
        ) -> *mut c_void;
        fn DestroyWindow(hwnd: *mut c_void) -> i32;
        fn DefWindowProcW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize;
        fn GetMessageW(
            lp_msg: *mut Msg,
            hwnd: *mut c_void,
            w_msg_filter_min: u32,
            w_msg_filter_max: u32,
        ) -> i32;
        fn TranslateMessage(lp_msg: *const Msg) -> i32;
        fn DispatchMessageW(lp_msg: *const Msg) -> isize;
        fn PostQuitMessage(n_exit_code: i32);
        fn PostMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> i32;
        fn SetLayeredWindowAttributes(
            hwnd: *mut c_void,
            cr_key: u32,
            b_alpha: u8,
            dw_flags: u32,
        ) -> i32;
        fn LoadCursorW(h_instance: *mut c_void, lp_cursor_name: *const u16) -> *mut c_void;
        fn SetCapture(hwnd: *mut c_void) -> *mut c_void;
        fn ReleaseCapture() -> i32;
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn TrackMouseEvent(lp_event_track: *mut TrackMouseEventStruct) -> i32;
        fn InvalidateRect(hwnd: *mut c_void, lp_rect: *const Rect, b_erase: i32) -> i32;
        fn BeginPaint(hwnd: *mut c_void, lp_paint: *mut PaintStruct) -> *mut c_void;
        fn EndPaint(hwnd: *mut c_void, lp_paint: *const PaintStruct) -> i32;
        fn FillRect(hdc: *mut c_void, lprc: *const Rect, hbr: *mut c_void) -> i32;
        fn SetTimer(
            hwnd: *mut c_void,
            n_id_event: usize,
            u_elapse: u32,
            lp_timer_func: *mut c_void,
        ) -> usize;
        fn KillTimer(hwnd: *mut c_void, u_id_event: usize) -> i32;
    }

    #[link(name = "gdi32")]
    unsafe extern "system" {
        fn CreateSolidBrush(color: u32) -> *mut c_void;
        fn CreatePen(i_style: i32, c_width: i32, color: u32) -> *mut c_void;
        fn SelectObject(hdc: *mut c_void, h: *mut c_void) -> *mut c_void;
        fn DeleteObject(ho: *mut c_void) -> i32;
        fn RoundRect(
            hdc: *mut c_void,
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
            width: i32,
            height: i32,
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
        fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    fn encode_wide(value: &str) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        std::ffi::OsStr::new(value)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn rgb(r: u8, g: u8, b: u8) -> u32 {
        (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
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

    fn set_visible_rect_fast(hwnd: *mut c_void, target: PixelRect) -> bool {
        let insets = visible_bounds(hwnd).map(|(_, i)| i).unwrap_or_default();
        let outer = expand_visible_rect_for_insets(target, insets);
        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                outer.left,
                outer.top,
                outer.width(),
                outer.height(),
                SWP_NOZORDER | SWP_NOACTIVATE,
            ) != 0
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
            if state.best_minimized.is_none() || is_preferred_window_title(state.client_id, &title)
            {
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

    struct SplitSessionState {
        gen: u64,
        qinghua_hwnd: *mut c_void,
        ext_hwnd: *mut c_void,
        work: PixelRect,
        split_x: i32,
        min_left_w: i32,
        min_right_w: i32,
        hovered: bool,
        dragging: bool,
        shown: bool,
        last_drag_apply: Instant,
    }

    fn position_splitter(splitter_hwnd: *mut c_void, work: PixelRect, split_x: i32) {
        let x = split_x - SPLITTER_WIDTH / 2;
        unsafe {
            SetWindowPos(
                splitter_hwnd,
                (-1isize) as *mut c_void, // HWND_TOPMOST
                x,
                work.top,
                SPLITTER_WIDTH,
                work.height(),
                SWP_NOACTIVATE,
            );
        }
    }

    fn apply_split_x_and_reconcile(
        state: &mut SplitSessionState,
        splitter_hwnd: *mut c_void,
        candidate_x: i32,
        final_pass: bool,
    ) {
        let mut target_x =
            clamp_split_x(state.work, candidate_x, state.min_left_w, state.min_right_w);
        let (left_rect, right_rect) = split_rects_for_x(state.work, target_x);

        let growing_left = target_x > state.split_x;
        if final_pass {
            if growing_left {
                let _ = apply_visible_rect(state.ext_hwnd, right_rect);
                let _ = apply_visible_rect(state.qinghua_hwnd, left_rect);
            } else {
                let _ = apply_visible_rect(state.qinghua_hwnd, left_rect);
                let _ = apply_visible_rect(state.ext_hwnd, right_rect);
            }
        } else if growing_left {
            let _ = set_visible_rect_fast(state.ext_hwnd, right_rect);
            let _ = set_visible_rect_fast(state.qinghua_hwnd, left_rect);
        } else {
            let _ = set_visible_rect_fast(state.qinghua_hwnd, left_rect);
            let _ = set_visible_rect_fast(state.ext_hwnd, right_rect);
        }

        // 若任一窗达到自身最小宽度被系统顶宽，动态记录最小宽度并把另一窗贴齐真实边界防重叠
        if let (Some((actual_left, _)), Some((actual_right, _))) = (
            visible_bounds(state.qinghua_hwnd),
            visible_bounds(state.ext_hwnd),
        ) {
            if actual_left.width() > left_rect.width() + 4 {
                state.min_left_w = state.min_left_w.max(actual_left.width());
                target_x = actual_left.right.min(state.work.right - state.min_right_w);
                let (_, adj_right) = split_rects_for_x(state.work, target_x);
                let _ = set_visible_rect_fast(state.ext_hwnd, adj_right);
            } else if actual_right.width() > right_rect.width() + 4 {
                state.min_right_w = state.min_right_w.max(actual_right.width());
                target_x = (state.work.right - actual_right.width())
                    .max(state.work.left + state.min_left_w);
                let (adj_left, adj_right) = split_rects_for_x(state.work, target_x);
                let _ = set_visible_rect_fast(state.ext_hwnd, adj_right);
                let _ = set_visible_rect_fast(state.qinghua_hwnd, adj_left);
            }
        }

        state.split_x = target_x;
        position_splitter(splitter_hwnd, state.work, target_x);
    }

    fn set_splitter_alpha(hwnd: *mut c_void, alpha: u8) {
        unsafe {
            SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA);
        }
    }

    unsafe extern "system" fn splitter_wnd_proc(
        hwnd: *mut c_void,
        msg: u32,
        wparam: usize,
        lparam: isize,
    ) -> isize {
        let ptr = unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) } as *mut SplitSessionState;
        if ptr.is_null() {
            return unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) };
        }
        let state = unsafe { &mut *ptr };

        match msg {
            WM_MOUSEACTIVATE => MA_NOACTIVATE,
            WM_PAINT => {
                let mut ps = std::mem::MaybeUninit::<PaintStruct>::zeroed();
                let hdc = unsafe { BeginPaint(hwnd, ps.as_mut_ptr()) };
                let mut rc = Rect::default();
                unsafe { GetClientRect(hwnd, &mut rc) };

                let bg_color = if state.dragging {
                    rgb(56, 56, 62)
                } else {
                    rgb(40, 40, 45)
                };
                let bg_brush = unsafe { CreateSolidBrush(bg_color) };
                unsafe {
                    FillRect(hdc, &rc, bg_brush);
                    DeleteObject(bg_brush);
                }

                // 中央绘制类 Windows 11 Snap Group 风格的竖向圆角拖拽胶囊
                let pill_w = 4;
                let pill_h = 56.min((rc.bottom - rc.top).max(20) / 3);
                let cx = (rc.left + rc.right) / 2;
                let cy = (rc.top + rc.bottom) / 2;
                let pill_color = if state.dragging {
                    rgb(245, 245, 250)
                } else {
                    rgb(205, 205, 214)
                };
                let pill_brush = unsafe { CreateSolidBrush(pill_color) };
                let pill_pen = unsafe { CreatePen(PS_SOLID, 1, pill_color) };
                unsafe {
                    let old_brush = SelectObject(hdc, pill_brush);
                    let old_pen = SelectObject(hdc, pill_pen);
                    RoundRect(
                        hdc,
                        cx - pill_w / 2,
                        cy - pill_h / 2,
                        cx + pill_w / 2,
                        cy + pill_h / 2,
                        4,
                        4,
                    );
                    SelectObject(hdc, old_brush);
                    SelectObject(hdc, old_pen);
                    DeleteObject(pill_brush);
                    DeleteObject(pill_pen);
                    EndPaint(hwnd, ps.as_ptr());
                }
                0
            }
            WM_MOUSEMOVE => {
                if !state.hovered {
                    state.hovered = true;
                    let mut tme = TrackMouseEventStruct {
                        cb_size: std::mem::size_of::<TrackMouseEventStruct>() as u32,
                        dw_flags: TME_LEAVE,
                        hwnd_track: hwnd,
                        dw_hover_time: 0,
                    };
                    unsafe {
                        TrackMouseEvent(&mut tme);
                    }
                    if !state.dragging {
                        set_splitter_alpha(hwnd, HOVER_ALPHA);
                        unsafe {
                            InvalidateRect(hwnd, std::ptr::null(), 1);
                        }
                    }
                }
                if state.dragging && state.last_drag_apply.elapsed() >= Duration::from_millis(16) {
                    let mut pt = Point::default();
                    if unsafe { GetCursorPos(&mut pt) } != 0 {
                        state.last_drag_apply = Instant::now();
                        apply_split_x_and_reconcile(state, hwnd, pt.x, false);
                    }
                }
                0
            }
            WM_MOUSELEAVE => {
                state.hovered = false;
                if !state.dragging {
                    set_splitter_alpha(hwnd, IDLE_ALPHA);
                }
                0
            }
            WM_LBUTTONDOWN => {
                state.dragging = true;
                state.last_drag_apply = Instant::now() - Duration::from_millis(32);
                unsafe {
                    SetCapture(hwnd);
                }
                set_splitter_alpha(hwnd, DRAG_ALPHA);
                unsafe {
                    InvalidateRect(hwnd, std::ptr::null(), 1);
                }
                0
            }
            WM_LBUTTONUP | WM_CAPTURECHANGED => {
                if state.dragging {
                    state.dragging = false;
                    if msg == WM_LBUTTONUP {
                        let mut pt = Point::default();
                        if unsafe { GetCursorPos(&mut pt) } != 0 {
                            apply_split_x_and_reconcile(state, hwnd, pt.x, true);
                        }
                        unsafe {
                            ReleaseCapture();
                        }
                    }
                    set_splitter_alpha(hwnd, if state.hovered { HOVER_ALPHA } else { IDLE_ALPHA });
                    unsafe {
                        InvalidateRect(hwnd, std::ptr::null(), 1);
                    }
                }
                0
            }
            WM_TIMER => {
                if SESSION_GEN.load(Ordering::SeqCst) != state.gen {
                    unsafe {
                        DestroyWindow(hwnd);
                    }
                    return 0;
                }
                let alive = unsafe {
                    IsWindow(state.qinghua_hwnd) != 0
                        && IsWindow(state.ext_hwnd) != 0
                        && IsWindowVisible(state.qinghua_hwnd) != 0
                        && IsWindowVisible(state.ext_hwnd) != 0
                        && IsIconic(state.qinghua_hwnd) == 0
                        && IsIconic(state.ext_hwnd) == 0
                        && IsZoomed(state.qinghua_hwnd) == 0
                        && IsZoomed(state.ext_hwnd) == 0
                };
                if !alive {
                    unsafe {
                        DestroyWindow(hwnd);
                    }
                    return 0;
                }

                if !state.dragging {
                    if let (Some((left_vis, _)), Some((right_vis, _))) = (
                        visible_bounds(state.qinghua_hwnd),
                        visible_bounds(state.ext_hwnd),
                    ) {
                        if let Some((new_x, _)) = detect_coupled_edge_change(
                            state.work,
                            state.split_x,
                            left_vis,
                            right_vis,
                        ) {
                            apply_split_x_and_reconcile(state, hwnd, new_x, false);
                        } else if !is_still_split_docked(state.work, left_vis, right_vis) {
                            unsafe {
                                DestroyWindow(hwnd);
                            }
                            return 0;
                        }
                    }
                }

                // 仅当轻画或外部软件处于前台（或正在拖拽中缝）时才显示中缝条，切去其他软件立刻隐藏
                let fg = unsafe { GetForegroundWindow() };
                let pair_active =
                    state.dragging || fg == state.qinghua_hwnd || fg == state.ext_hwnd || fg == hwnd;
                if pair_active && !state.shown {
                    state.shown = true;
                    unsafe {
                        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    }
                    position_splitter(hwnd, state.work, state.split_x);
                } else if !pair_active && state.shown {
                    state.shown = false;
                    state.hovered = false;
                    set_splitter_alpha(hwnd, IDLE_ALPHA);
                    unsafe {
                        ShowWindow(hwnd, SW_HIDE);
                    }
                }
                0
            }
            WM_CLOSE => {
                unsafe {
                    DestroyWindow(hwnd);
                }
                0
            }
            WM_DESTROY => {
                unsafe {
                    KillTimer(hwnd, TIMER_ID_SYNC);
                    SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
                    PostQuitMessage(0);
                }
                let _ = ACTIVE_SPLITTER_HWND.compare_exchange(
                    hwnd as isize,
                    0,
                    Ordering::SeqCst,
                    Ordering::SeqCst,
                );
                0
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    fn run_interactive_divider_loop(
        gen: u64,
        qinghua_hwnd: *mut c_void,
        ext_hwnd: *mut c_void,
        work: PixelRect,
        initial_split_x: i32,
    ) {
        let class_name = encode_wide("QinghuaSplitDividerClass");
        let h_instance = unsafe { GetModuleHandleW(std::ptr::null()) };

        let _ = CLASS_REGISTERED.get_or_init(|| {
            let wc = WndClassExW {
                cb_size: std::mem::size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: splitter_wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance,
                h_icon: std::ptr::null_mut(),
                h_cursor: unsafe { LoadCursorW(std::ptr::null_mut(), IDC_SIZEWE as *const u16) },
                hbr_background: std::ptr::null_mut(),
                lpsz_menu_name: std::ptr::null(),
                lpsz_class_name: class_name.as_ptr(),
                h_icon_sm: std::ptr::null_mut(),
            };
            unsafe { RegisterClassExW(&wc) != 0 }
        });

        let title = encode_wide("QinghuaSplitDivider");
        let splitter_hwnd = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TOPMOST,
                class_name.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                initial_split_x - SPLITTER_WIDTH / 2,
                work.top,
                SPLITTER_WIDTH,
                work.height(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                h_instance,
                std::ptr::null_mut(),
            )
        };
        if splitter_hwnd.is_null() {
            return;
        }

        let mut session = Box::new(SplitSessionState {
            gen,
            qinghua_hwnd,
            ext_hwnd,
            work,
            split_x: initial_split_x,
            min_left_w: 520.min(work.width() / 2),
            min_right_w: 420.min(work.width() / 2),
            hovered: false,
            dragging: false,
            shown: true,
            last_drag_apply: Instant::now(),
        });

        ACTIVE_SPLITTER_HWND.store(splitter_hwnd as isize, Ordering::SeqCst);
        unsafe {
            SetWindowLongPtrW(
                splitter_hwnd,
                GWLP_USERDATA,
                (&mut *session as *mut SplitSessionState) as isize,
            );
            set_splitter_alpha(splitter_hwnd, IDLE_ALPHA);
            ShowWindow(splitter_hwnd, SW_SHOWNOACTIVATE);
            SetTimer(splitter_hwnd, TIMER_ID_SYNC, 120, std::ptr::null_mut());
        }

        let mut msg = std::mem::MaybeUninit::<Msg>::zeroed();
        while unsafe { GetMessageW(msg.as_mut_ptr(), std::ptr::null_mut(), 0, 0) } > 0 {
            unsafe {
                TranslateMessage(msg.as_ptr());
                DispatchMessageW(msg.as_ptr());
            }
        }

        drop(session);
    }

    pub fn tile_windows(qinghua_hwnd_raw: isize, client_id: &str) {
        let gen = SESSION_GEN.fetch_add(1, Ordering::SeqCst) + 1;
        let prev_splitter = ACTIVE_SPLITTER_HWND.swap(0, Ordering::SeqCst);
        if prev_splitter != 0 {
            unsafe {
                PostMessageW(prev_splitter as *mut c_void, WM_CLOSE, 0, 0);
            }
        }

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
            if SESSION_GEN.load(Ordering::SeqCst) != gen {
                return;
            }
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
        let mut final_left = left_rect;
        let mut final_right = right_rect;
        if apply_visible_rect(ext_hwnd, right_rect) {
            if let Some((actual_right, _)) = visible_bounds(ext_hwnd) {
                if let Some((adj_left, adj_right)) =
                    reconcile_rects_for_actual_right(work, right_rect, actual_right)
                {
                    final_left = adj_left;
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
            // 同步测一次轻画实际左界，防止 1024px 最小宽在窄屏下与右侧重叠
            if let Some((actual_left, _)) = visible_bounds(qinghua_hwnd) {
                if actual_left.width() > final_left.width() + 4 {
                    let split_x = actual_left.right.min(work.right - 360);
                    let (_, adj_right) = split_rects_for_x(work, split_x);
                    final_right = adj_right;
                    let _ = apply_visible_rect(ext_hwnd, adj_right);
                }
            }
            unsafe {
                SetForegroundWindow(ext_hwnd);
            }

            if SESSION_GEN.load(Ordering::SeqCst) == gen {
                run_interactive_divider_loop(gen, qinghua_hwnd, ext_hwnd, work, final_right.left);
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
    fn clamps_split_x_and_detects_coupled_border_drag() {
        let work = PixelRect {
            left: 0,
            top: 0,
            right: 2560,
            bottom: 1392,
        };
        assert_eq!(clamp_split_x(work, 100, 1024, 420), 1024);
        assert_eq!(clamp_split_x(work, 2400, 1024, 420), 2140);
        assert_eq!(clamp_split_x(work, 1500, 1024, 420), 1500);

        let (l0, r0) = split_rects_for_x(work, 1690);
        assert!(is_still_split_docked(work, l0, r0));
        assert_eq!(detect_coupled_edge_change(work, 1690, l0, r0), None);

        // 用户直接拖动左窗（轻画）右边向右扩展到 1850
        let l_dragged = PixelRect { right: 1850, ..l0 };
        assert_eq!(
            detect_coupled_edge_change(work, 1690, l_dragged, r0),
            Some((1850, true))
        );

        // 用户直接拖动右窗（外部软件）左边向左扩展到 1400
        let r_dragged = PixelRect { left: 1400, ..r0 };
        assert_eq!(
            detect_coupled_edge_change(work, 1690, l0, r_dragged),
            Some((1400, false))
        );

        // 用户将左窗拖离屏幕左缘（主动解除分屏）
        let l_undocked = PixelRect {
            left: 200,
            top: 120,
            right: 1400,
            bottom: 1000,
        };
        assert!(!is_still_split_docked(work, l_undocked, r0));
        assert_eq!(detect_coupled_edge_change(work, 1690, l_undocked, r0), None);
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
