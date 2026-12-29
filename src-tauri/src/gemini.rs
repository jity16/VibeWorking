//! One headless turn per run. The prompt is delivered through stdin, never a shell.
use crate::state::ProviderEvent;
use serde_json::{json, Value};
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, Command};

pub fn spawn(program: &str, cwd: &str) -> Result<Child, String> {
    Command::new(program)
        .args(["--output-format", "json", "--approval-mode", "default"])
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("无法启动 Gemini CLI：{e}"))
}

pub async fn run(
    mut child: Child,
    prompt: &str,
) -> Result<(Option<String>, ProviderEvent), String> {
    let mut input = child.stdin.take().ok_or("Gemini 未提供输入通道")?;
    let write = async move {
        let sent = input.write_all(prompt.as_bytes()).await;
        drop(input);
        sent
    };
    let (sent, output) = tokio::join!(write, child.wait_with_output());
    let output = output.map_err(|e| e.to_string())?;
    let result = decode(&output.stdout, output.status.success())?;
    sent.map_err(|e| format!("Gemini 输入未送达：{e}"))?;
    Ok(result)
}

fn decode(bytes: &[u8], success: bool) -> Result<(Option<String>, ProviderEvent), String> {
    let value: Value = serde_json::from_slice(bytes)
        .map_err(|_| "Gemini 没有返回有效 JSON，请检查本机登录状态、项目授权和 CLI 版本。")?;
    if !success || value.get("error").is_some_and(|e| !e.is_null()) {
        let reason = value
            .pointer("/error/message")
            .and_then(Value::as_str)
            .unwrap_or("请检查本机登录状态与工具权限。");
        return Err(format!(
            "Gemini 执行失败：{}",
            reason.chars().take(400).collect::<String>()
        ));
    }
    let text = value
        .get("response")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or("Gemini 未返回可验收的内容")?;
    let id = value
        .get("session_id")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let event = ProviderEvent::from_json(
        "turn/completed",
        json!({"status":"completed","text":text}),
        "gemini-cli",
        None,
    );
    Ok((id, event))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_verified_output() {
        assert!(decode(b"not json", true).is_err());
        assert!(decode(br#"{"response":"partial"}"#, false).is_err());
        assert!(decode(
            br#"{"error":{"message":"denied"},"response":"partial"}"#,
            true
        )
        .is_err());
        assert!(decode(br#"{"response":""}"#, true).is_err());
    }

    #[tokio::test]
    async fn passes_literal_multiline_input_and_extracts_output() {
        let script = r#"body=$(cat); test "$body" = '--literal $HOME
second line' || exit 1
printf '%s' '{"session_id":"sid","response":"done"}'"#;
        let child = Command::new("/bin/sh")
            .args(["-c", script])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let (id, event) = run(child, "--literal $HOME\nsecond line").await.unwrap();
        assert_eq!(id.as_deref(), Some("sid"));
        assert_eq!(event.payload["text"], "done");
        assert_eq!(event.event_type, "turn/completed");
    }
}
