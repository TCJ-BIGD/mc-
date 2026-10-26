mod r#macro;
pub mod tools;

use axum::extract::Request;
use axum::http::{StatusCode, header::AUTHORIZATION};
use axum::middleware::{self, Next};
use axum::response::Response;
use rmcp::handler::server::router::Router;
use rmcp::model::{CallToolResult, Implementation, ServerCapabilities, ServerInfo};
use rmcp::transport::streamable_http_server::{
  StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
};
use rmcp::{ErrorData as McpError, ServerHandler};
use sdcl_types::error::{SJMCLError, SJMCLResult};
use sdcl_types::storage::Storage;
use serde::Serialize;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};

use crate::launcher_config::models::{LauncherConfig, LauncherMcpServerConfig};
use crate::utils::sys_info::find_free_port;

pub const MCP_SERVER_HOST: &str = "127.0.0.1";
pub const MCP_SERVER_PATH: &str = "/mcp";

#[derive(Clone)]
pub struct McpContext {
  pub app_handle: AppHandle,
}

impl McpContext {
  pub fn new(app_handle: AppHandle) -> Self {
    Self { app_handle }
  }
}

impl ServerHandler for McpContext {
  fn get_info(&self) -> ServerInfo {
    ServerInfo::new(ServerCapabilities::builder().enable_tools().build())
      .with_server_info(
        Implementation::new("sdcl-mcp", env!("CARGO_PKG_VERSION"))
          .with_title("SDCL MCP")
          .with_description("MCP tools exposed by SDCL, a modern Minecraft launcher"),
      )
      .with_instructions(
        "Use tools to query Minecraft instances and accounts managed by SDCL. When a tool requires instance_id, first list available instances and then pass one returned id. This server is intended for local trusted clients."
      )
  }
}

pub fn command_result_to_tool_result<T>(
  command_result: SJMCLResult<T>,
) -> Result<CallToolResult, McpError>
where
  T: Serialize,
{
  let value = command_result.map_err(|e| McpError::internal_error(e.0, None))?;

  let json_value = serde_json::to_value(value).map_err(|e| {
    McpError::internal_error(format!("failed to serialize command result: {e}"), None)
  })?;

  // convert to object, support most MCP clients (e.g. Claude Desktop)
  let structured_content = match json_value {
    serde_json::Value::Object(_) => json_value,
    serde_json::Value::Array(_) => serde_json::json!({ "items": json_value }),
    _ => serde_json::json!({ "value": json_value }),
  };

  Ok(CallToolResult::structured(structured_content))
}

pub fn run(app_handle: AppHandle, mcp_config: &LauncherMcpServerConfig) {
  let enabled = mcp_config.enabled;
  let port = mcp_config.port;

  if !enabled {
    return;
  }

  // Ensure the server requires authentication. An empty config token is replaced
  // by a randomly generated one that is persisted, so external MCP clients must
  // present `Authorization: Bearer <token>` (the server is reachable by any local process).
  let token = resolve_or_generate_token(&app_handle, mcp_config);

  // bind preset fixed port.
  match find_free_port(Some(port)) {
    Ok(free_port) if free_port == port => {}
    Ok(free_port) => {
      log::warn!(
        "MCP server unavailable, configured port {} is occupied (next free: {}).",
        port,
        free_port
      );
      return;
    }
    Err(err) => {
      log::warn!(
        "MCP server unavailable, failed to probe free port: {}",
        err.0
      );
      return;
    }
  }

  let bind_addr = format!("{MCP_SERVER_HOST}:{port}");
  let listener = (|| -> std::io::Result<tokio::net::TcpListener> {
    let std_listener = std::net::TcpListener::bind(&bind_addr)?;
    std_listener.set_nonblocking(true)?;
    tokio::net::TcpListener::from_std(std_listener)
  })();
  let listener = match listener {
    Ok(listener) => listener,
    Err(err) => {
      log::warn!("MCP server unavailable, failed to prepare listener on {bind_addr}: {err}");
      return;
    }
  };

  log::info!("MCP server endpoint: http://{bind_addr}{MCP_SERVER_PATH}");

  // spawn MCP server
  tauri::async_runtime::spawn(async move {
    if let Err(e) = serve(app_handle.clone(), listener, port, token).await {
      log::error!("MCP HTTP server exited with error: {}", e.0);
    }
  });
}

async fn serve(
  app_handle: AppHandle,
  listener: tokio::net::TcpListener,
  port: u16,
  token: String,
) -> SJMCLResult<()> {
  let service_app_handle = app_handle.clone();
  let service: StreamableHttpService<Router<McpContext>, LocalSessionManager> =
    StreamableHttpService::new(
      move || {
        Ok(
          Router::new(McpContext::new(service_app_handle.clone())).with_tools(tools::tool_routes()),
        )
      },
      Default::default(),
      StreamableHttpServerConfig::default().with_stateful_mode(true),
    );

  // Reject any request that does not present the configured bearer token.
  let token = Arc::new(token);
  let auth_layer = middleware::from_fn({
    let token = token.clone();
    move |req: Request, next: Next| {
      let token = token.clone();
      async move { require_token(req, next, token).await }
    }
  });

  let axum_router = axum::Router::new()
    .nest_service(MCP_SERVER_PATH, service)
    .layer(auth_layer);
  let bind_addr = format!("{MCP_SERVER_HOST}:{port}");

  log::info!(
    "MCP HTTP server listening on http://{}{}",
    bind_addr,
    MCP_SERVER_PATH
  );

  axum::serve(listener, axum_router)
    .await
    .map_err(|e| SJMCLError(e.to_string()))?;

  Ok(())
}

/// Middleware that requires a valid bearer token for every MCP request.
async fn require_token(
  req: Request,
  next: Next,
  token: Arc<String>,
) -> Result<Response, StatusCode> {
  if token.is_empty() {
    return Err(StatusCode::UNAUTHORIZED);
  }

  let provided = req
    .headers()
    .get(AUTHORIZATION)
    .and_then(|v| v.to_str().ok())
    .map(|s| {
      s.strip_prefix("Bearer ")
        .or_else(|| s.strip_prefix("bearer "))
        .unwrap_or(s)
        .to_string()
    })
    .or_else(|| {
      // also accept ?token= for clients that cannot set headers
      req.uri().query().and_then(|q| {
        q.split('&').find_map(|kv| {
          let mut it = kv.splitn(2, '=');
          match (it.next(), it.next()) {
            (Some("token"), Some(v)) => Some(v.to_string()),
            _ => None,
          }
        })
      })
    });

  match provided {
    Some(p) if constant_time_eq(&p, &token) => Ok(next.run(req).await),
    _ => Err(StatusCode::UNAUTHORIZED),
  }
}

/// Length-aware constant-time string comparison to avoid trivial timing leaks.
fn constant_time_eq(a: &str, b: &str) -> bool {
  if a.len() != b.len() {
    return false;
  }
  let mut diff = 0u8;
  for (x, y) in a.as_bytes().iter().zip(b.as_bytes().iter()) {
    diff |= x ^ y;
  }
  diff == 0
}

/// Returns the configured token, generating and persisting a random one if unset.
fn resolve_or_generate_token(
  app_handle: &AppHandle,
  mcp_config: &LauncherMcpServerConfig,
) -> String {
  if !mcp_config.token.is_empty() {
    return mcp_config.token.clone();
  }

  // 32 random bytes -> 64 hex chars.
  let token: String = (0..32)
    .map(|_| format!("{:02x}", rand::random::<u8>()))
    .collect();

  if let Some(binding) = app_handle.try_state::<Mutex<LauncherConfig>>() {
    if let Ok(mut state) = binding.lock() {
      state.intelligence.mcp_server.launcher.token = token.clone();
      let _ = state.save();
    }
  }

  log::info!(
    "MCP server auth token auto-generated; configure your MCP client with: Authorization: Bearer {}",
    token
  );
  token
}
