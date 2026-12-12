use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamRequest {
    pub request_id: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub messages: Vec<AiMessage>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiStreamEvent {
    request_id: String,
    delta: Option<String>,
    done: bool,
    error: Option<String>,
}

pub async fn stream_openai_chat(app: AppHandle, req: AiStreamRequest) -> Result<(), String> {
    let url = format!("{}/chat/completions", req.base_url.trim_end_matches('/'));
    let client = reqwest::Client::new();

    let resp = client
        .post(&url)
        .bearer_auth(req.api_key.trim())
        .json(&serde_json::json!({
            "model": req.model,
            "messages": req.messages,
            "stream": true,
            "temperature": 0.3
        }))
        .send()
        .await
        .map_err(|e| format!("请求 AI 接口失败: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("AI 接口返回 {status}: {body}"));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("读取流式响应失败: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(pos) = buffer.find('\n') {
            let line = buffer[..pos].trim().to_string();
            buffer.drain(..=pos);
            if !line.starts_with("data:") {
                continue;
            }
            let data = line.trim_start_matches("data:").trim();
            if data == "[DONE]" {
                let _ = app.emit(
                    "ai-chat-stream",
                    AiStreamEvent {
                        request_id: req.request_id.clone(),
                        delta: None,
                        done: true,
                        error: None,
                    },
                );
                return Ok(());
            }
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(data) {
                if let Some(delta) = val["choices"][0]["delta"]["content"].as_str() {
                    let _ = app.emit(
                        "ai-chat-stream",
                        AiStreamEvent {
                            request_id: req.request_id.clone(),
                            delta: Some(delta.to_string()),
                            done: false,
                            error: None,
                        },
                    );
                }
            }
        }
    }

    let _ = app.emit(
        "ai-chat-stream",
        AiStreamEvent {
            request_id: req.request_id,
            delta: None,
            done: true,
            error: None,
        },
    );
    Ok(())
}
