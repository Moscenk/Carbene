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
    #[serde(default)]
    pub tools: Option<serde_json::Value>,
    /// 可选的额外请求体字段（如思考模式开关 chat_template_kwargs / enable_thinking）
    #[serde(default)]
    pub extra: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiStreamEvent {
    request_id: String,
    delta: Option<String>,
    /// 思维链增量（reasoning_content / reasoning / thinking 等 OpenAI 兼容字段）
    reasoning_delta: Option<String>,
    tool_call_delta: Option<serde_json::Value>,
    done: bool,
    error: Option<String>,
}

/// 从流式 delta 中提取思维链文本，兼容主流 OpenAI 兼容端的不同字段命名。
fn extract_reasoning_delta(delta_obj: &serde_json::Value) -> Option<String> {
    for key in ["reasoning_content", "reasoning", "thinking", "thinking_content"] {
        if let Some(s) = delta_obj.get(key).and_then(|v| v.as_str()) {
            if !s.is_empty() {
                return Some(s.to_string());
            }
        }
    }
    None
}

fn validate_http_base_url(base_url: &str) -> Result<String, String> {
    let base = base_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("请先填写 Base URL".to_string());
    }
    let lower = base.to_ascii_lowercase();
    if !lower.starts_with("https://") && !lower.starts_with("http://") {
        return Err("Base URL 仅支持 http:// 或 https:// 协议".to_string());
    }
    Ok(base.to_string())
}

pub async fn stream_openai_chat(app: AppHandle, req: AiStreamRequest) -> Result<(), String> {
    let base = validate_http_base_url(&req.base_url)?;
    let url = format!("{base}/chat/completions");
    let client = crate::sidecar_onnx_suite::apply_network_proxy_for_url(
        reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .read_timeout(std::time::Duration::from_secs(90)),
        &url,
    )
    .build()
    .map_err(|e| format!("初始化 AI HTTP 客户端失败: {e}"))?;

    let mut body = serde_json::json!({
        "model": req.model,
        "messages": req.messages,
        "stream": true,
        "temperature": 0.3
    });
    if let Some(tools) = &req.tools {
        body["tools"] = tools.clone();
        body["tool_choice"] = serde_json::json!("auto");
    }
    if let Some(serde_json::Value::Object(extra)) = &req.extra {
        for (k, v) in extra {
            body[k] = v.clone();
        }
    }

    let mut resp = client
        .post(&url)
        .bearer_auth(req.api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("请求 AI 接口失败: {e}"))?;

    // 逐级降级：先去掉思考模式等扩展字段，再去掉 tools，兼容严格校验的 OpenAI 兼容端
    if req.extra.is_some()
        && (resp.status() == reqwest::StatusCode::BAD_REQUEST
            || resp.status() == reqwest::StatusCode::UNPROCESSABLE_ENTITY)
    {
        let mut retry = serde_json::json!({
            "model": req.model,
            "messages": req.messages,
            "stream": true,
            "temperature": 0.3
        });
        if let Some(tools) = &req.tools {
            retry["tools"] = tools.clone();
            retry["tool_choice"] = serde_json::json!("auto");
        }
        resp = client
            .post(&url)
            .bearer_auth(req.api_key.trim())
            .json(&retry)
            .send()
            .await
            .map_err(|e| format!("请求 AI 接口失败: {e}"))?;
    }

    // 部分轻量级兼容端不支持 OpenAI tools 参数时返回 400/422，自动降级为纯文本对话并保留 ```carbene-tool 协议
    if req.tools.is_some()
        && (resp.status() == reqwest::StatusCode::BAD_REQUEST
            || resp.status() == reqwest::StatusCode::UNPROCESSABLE_ENTITY)
    {
        let fallback_body = serde_json::json!({
            "model": req.model,
            "messages": req.messages,
            "stream": true,
            "temperature": 0.3
        });
        resp = client
            .post(&url)
            .bearer_auth(req.api_key.trim())
            .json(&fallback_body)
            .send()
            .await
            .map_err(|e| format!("请求 AI 接口失败: {e}"))?;
    }

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("AI 接口返回 {status}: {err_body}"));
    }

    let mut stream = resp.bytes_stream();
    let mut raw_buf: Vec<u8> = Vec::new();

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("读取流式响应失败: {e}"))?;
        raw_buf.extend_from_slice(&bytes);

        while let Some(pos) = raw_buf.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = raw_buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line_bytes).trim().to_string();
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
                        reasoning_delta: None,
                        tool_call_delta: None,
                        done: true,
                        error: None,
                    },
                );
                return Ok(());
            }
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(data) {
                let delta_obj = &val["choices"][0]["delta"];
                let text_delta = delta_obj["content"].as_str().map(|s| s.to_string());
                let reasoning_delta = extract_reasoning_delta(delta_obj);
                let tc_delta = delta_obj.get("tool_calls").filter(|v| v.is_array()).cloned();
                if text_delta.is_some() || reasoning_delta.is_some() || tc_delta.is_some() {
                    let _ = app.emit(
                        "ai-chat-stream",
                        AiStreamEvent {
                            request_id: req.request_id.clone(),
                            delta: text_delta,
                            reasoning_delta,
                            tool_call_delta: tc_delta,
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
            reasoning_delta: None,
            tool_call_delta: None,
            done: true,
            error: None,
        },
    );
    Ok(())
}

pub async fn fetch_openai_models(
    base_url: String,
    api_key: String,
) -> Result<Vec<String>, String> {
    let base = validate_http_base_url(&base_url)?;
    let url = format!("{base}/models");
    let client = crate::sidecar_onnx_suite::apply_network_proxy_for_url(
        reqwest::Client::builder().timeout(std::time::Duration::from_secs(20)),
        &url,
    )
    .build()
    .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))?;

    let mut req = client.get(&url);
    let key = api_key.trim();
    if !key.is_empty() {
        req = req.bearer_auth(key);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("拉取模型列表失败: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("模型列表接口返回 {status}: {body}"));
    }

    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("解析模型列表 JSON 失败: {e}"))?;

    let mut ids: Vec<String> = Vec::new();
    if let Some(arr) = val.get("data").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                let s = id.trim();
                if !s.is_empty() {
                    ids.push(s.to_string());
                }
            }
        }
    } else if let Some(arr) = val.get("models").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(name) = item
                .get("name")
                .or_else(|| item.get("id"))
                .and_then(|v| v.as_str())
            {
                let s = name.trim();
                if !s.is_empty() {
                    ids.push(s.to_string());
                }
            }
        }
    }

    ids.sort();
    ids.dedup();
    Ok(ids)
}
