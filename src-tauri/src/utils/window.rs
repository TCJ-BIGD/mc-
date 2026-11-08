use sdcl_types::error::{SJMCLError, SJMCLResult};
use tauri::utils::config::WindowConfig;
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

#[cfg(target_os = "macos")]
use tauri::{TitleBarStyle, utils::config::LogicalPosition};

#[cfg(target_os = "windows")]
use tauri_plugin_decorum::WebviewWindowExt;

/// Retrieves a window configuration defined in `tauri.conf.json`.
///
/// # Arguments
///
/// * `app` - The Tauri AppHandle.
/// * `label` - The label of the `WindowConfig` in `tauri.conf.json`.
///
/// # Examples
///
/// ```rust,ignore
/// let config = get_webview_window_config(app, "game_log")?;
/// ```
///
/// # Returns
///
/// A clone of the requested `WindowConfig`.
///
/// # Errors
///
/// Returns an error if no configuration with the given label exists.
pub fn get_webview_window_config(app: &AppHandle, label: &str) -> SJMCLResult<WindowConfig> {
  let window_config = app
    .config()
    .app
    .windows
    .iter()
    .find(|cfg| cfg.label == label)
    .ok_or_else(|| SJMCLError(format!("Config label '{}' not found", label)))?;

  Ok(window_config.clone())
}

/// Creates a new webview window using the configuration defined in `tauri.conf.json`
/// under the given `config_label`, and uses the provided `label` as the window identifier.
///
/// Tauri enforces a strict rule: [**window labels must be unique**](https://docs.rs/tauri/2.0.0-rc/tauri/webview/struct.WebviewWindowBuilder.html#method.from_config).
/// This function allows reusing a predefined `WindowConfig` while specifying a custom
/// `label` to avoid conflicts. This is particularly useful when you want to create
/// multiple windows with the same configuration but different identifiers.
///
/// # Arguments
///
/// * `app` - The Tauri AppHandle.
/// * `label` - The label of the new window.
/// * `config_label` - The label of the configuration template in `tauri.conf.json`.
/// * `url` - An optional URL that overrides the template configuration.
/// * `custom_overlaid` - Whether to apply the custom overlaid titlebar configuration.
///
/// # Examples
///
/// ```rust,ignore
/// let window = create_webview_window(app, "game_log_1", "game_log", None, true).await?;
/// ```
///
/// # Returns
///
/// The created `WebviewWindow`.
///
/// # Errors
///
/// Returns an error if the configuration template cannot be found or the window cannot be created.
pub async fn create_webview_window(
  app: &AppHandle,
  label: &str,
  config_label: &str,
  url: Option<Url>,
  custom_overlaid: bool,
) -> SJMCLResult<WebviewWindow> {
  let mut config = get_webview_window_config(app, config_label)?;
  config.label = label.to_string();
  if let Some(url) = url {
    config.url = WebviewUrl::External(url);
  }

  create_webview_window_with_config(app, config, custom_overlaid).await
}

/// Creates a window using the provided configuration.
///
/// When `custom_overlaid` is enabled, its titlebar settings override the
/// corresponding fields in `config`.
///
/// # Arguments
///
/// * `app` - The Tauri AppHandle.
/// * `config` - The window configuration.
/// * `custom_overlaid` - Whether to apply the custom overlaid titlebar configuration.
///
/// # Examples
///
/// ```rust,ignore
/// let window = create_webview_window_with_config(app, config, true).await?;
/// ```
///
/// # Returns
///
/// The created `WebviewWindow`.
///
/// # Errors
///
/// Returns an error if the window cannot be created.
/// Applies the full-bleed (custom overlaid titlebar) settings to a window
/// config. Split out of the constructor so the platform decisions can be
/// asserted by unit tests without starting a Tauri runtime.
fn apply_custom_overlaid(config: &mut WindowConfig) {
  config.min_width.get_or_insert(800.0);
  config.min_height.get_or_insert(550.0);

  #[cfg(not(target_os = "macos"))]
  {
    config.decorations = false;
  }

  #[cfg(target_os = "linux")]
  {
    config.transparent = true;
  }

  #[cfg(target_os = "macos")]
  {
    config.decorations = true;
    config.title_bar_style = TitleBarStyle::Overlay;
    config.hidden_title = true;
    config.traffic_light_position = Some(LogicalPosition { x: 10.0, y: 12.0 });
  }
}

pub async fn create_webview_window_with_config(
  app: &AppHandle,
  mut config: WindowConfig,
  custom_overlaid: bool,
) -> SJMCLResult<WebviewWindow> {
  if custom_overlaid {
    apply_custom_overlaid(&mut config);
  }

  #[allow(unused_variables)]
  let window = WebviewWindowBuilder::from_config(app, &config)
    .map_err(SJMCLError::from)?
    .build()
    .map_err(SJMCLError::from)?;

  #[cfg(target_os = "windows")]
  if custom_overlaid && let Err(e) = window.create_overlay_titlebar() {
    log::warn!("Failed to setup native windows caption buttons: {e}");
  }

  Ok(window)
}

/// Windows 11 rounds every window by default. For a full-bleed dark launcher
/// that rounding reads as four "cut" corners with the desktop wallpaper / the
/// translucent taskbar showing through them. Ask DWM to keep the window square
/// instead. The attribute is ignored on pre-Windows-11 builds, so this is a
/// no-op there.
/// DWMWA_WINDOW_CORNER_PREFERENCE — only honoured on Windows 11 build 22000+.
#[cfg(target_os = "windows")]
const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
/// DWMWCP_DONOTROUND — keep the window square instead of rounding it.
#[cfg(target_os = "windows")]
const DWMWCP_DONOTROUND: u32 = 1;

/// The exact (attribute, value, byte-length) triple handed to
/// `DwmSetWindowAttribute`. Kept pure so the square-corner contract is
/// testable without creating a real window / HWND.
#[cfg(target_os = "windows")]
fn corner_preference_payload() -> (u32, u32, u32) {
  (
    DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
    std::mem::size_of::<u32>() as u32,
  )
}

#[cfg(target_os = "windows")]
pub fn disable_rounded_corners(window: &WebviewWindow) {
  use winapi::shared::minwindef::DWORD;
  use winapi::shared::windef::HWND;
  use winapi::um::dwmapi::DwmSetWindowAttribute;

  let (attribute, preference, size) = corner_preference_payload();
  if let Ok(hwnd) = window.hwnd() {
    let hwnd = hwnd.0 as HWND;
    unsafe {
      DwmSetWindowAttribute(
        hwnd,
        attribute as DWORD,
        &preference as *const DWORD as *const winapi::ctypes::c_void,
        size as DWORD,
      );
    }
  }
}

// pub async fn create_webview_window(
//   app: &AppHandle,
//   label: &str,
//   url: Url,
//   width: f64,
//   height: f64,
//   center: bool,
// ) -> Result<WebviewWindow, Error> {
//   let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
//     .title("")
//     .build()?;

//   window.set_size(Size::Logical(LogicalSize::new(width, height)))?;

//   if center {
//     window.center()?;
//   }

//   Ok(window)
// }

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn custom_overlaid_fills_minimum_size_but_keeps_explicit_values() {
    let mut cfg = WindowConfig::default();
    apply_custom_overlaid(&mut cfg);
    assert_eq!(cfg.min_width, Some(800.0));
    assert_eq!(cfg.min_height, Some(550.0));

    let mut explicit = WindowConfig::default();
    explicit.min_width = Some(1024.0);
    explicit.min_height = Some(768.0);
    apply_custom_overlaid(&mut explicit);
    assert_eq!(explicit.min_width, Some(1024.0));
    assert_eq!(explicit.min_height, Some(768.0));
  }

  #[cfg(not(target_os = "macos"))]
  #[test]
  fn full_bleed_window_has_no_native_decorations() {
    let mut cfg = WindowConfig::default();
    apply_custom_overlaid(&mut cfg);
    assert!(
      !cfg.decorations,
      "rounded corners only show through on undecorated full-bleed windows"
    );
  }

  #[cfg(target_os = "windows")]
  #[test]
  fn dwm_payload_requests_square_corners() {
    let (attribute, preference, size) = corner_preference_payload();
    assert_eq!(attribute, 33, "DWMWA_WINDOW_CORNER_PREFERENCE");
    assert_eq!(preference, 1, "DWMWCP_DONOTROUND");
    assert_eq!(size, 4, "a DWORD is 4 bytes");
  }
}
