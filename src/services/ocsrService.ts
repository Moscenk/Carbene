/**
 * 化学结构图片识别转换服务 (OCSR: Optical Chemical Structure Recognition)
 * 三层引擎设计（默认免配置可用）：
 * 1. L1 本地 Smart-PNG 零延迟还原：直接解析 PNG tEXt 元数据块中的 Carbene 结构数据（离线瞬时）。
 * 2. L2 免费公开 DECIMER 深度学习服务（默认）：调用耶拿大学开源 Cheminformatics Microservice
 *    `POST https://api.naturalproducts.net/latest/ocsr/generate_smiles`，无需 API Key。
 * 3. L3 自定义多模态视觉大模型（可选）：复用右侧「AI 助手」已配置的 OpenAI-compatible 视觉接口。
 *
 * 所有识别结果强制经 OpenChemLib 确定性解析校验与 2D 坐标重建，杜绝无效/幻觉 SMILES 上画布。
 */

import { computeMolecularAnnotation, type MolecularAnnotation } from '../kernel/condensedFormula';
import { parseMolfileV2000 } from '../kernel/kernelBridge';
import type { ChemGraph } from '../kernel/types';
import { smilesTo2DMolfileWorker } from './oclWorkerClient';

export type OcsrEngineMode = 'decimer' | 'vision_ai';

export interface OcsrRecognitionResult {
  smiles: string;
  nameZh: string;
  confidence: 'high' | 'medium' | 'low';
  notes: string;
  graph: ChemGraph;
  annotation: MolecularAnnotation;
  engine: string;
}

export interface OcsrVisionConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

const DECIMER_PUBLIC_ENDPOINT = 'https://api.naturalproducts.net/latest/ocsr/generate_smiles';

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const m = dataUrl.match(/^data:([^;,]+);base64,(.+)$/i);
  if (!m) throw new Error('无效的图片 DataURL 格式');
  const mime = m[1];
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime };
}

/**
 * L1: 离线读取 Carbene Smart-PNG tEXt 元数据块（键名包含 carbene / smiles / mol）
 */
export function extractEmbeddedStructureFromPng(
  dataUrl: string
): { smiles?: string; name?: string } | null {
  try {
    const { bytes, mime } = dataUrlToBytes(dataUrl);
    if (!mime.includes('png') || bytes.length < 24) return null;
    // PNG signature check
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;
    const decoder = new TextDecoder('utf-8');
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
      const len = view.getUint32(0);
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      const dataStart = offset + 8;
      if (dataStart + len > bytes.length) break;
      if (type === 'tEXt' && len > 2) {
        const chunk = bytes.subarray(dataStart, dataStart + len);
        const nul = chunk.indexOf(0);
        if (nul > 0) {
          const key = decoder.decode(chunk.subarray(0, nul)).toLowerCase();
          const val = decoder.decode(chunk.subarray(nul + 1)).trim();
          if (key.includes('carbene') || key === 'smiles') {
            try {
              const obj = JSON.parse(val) as { smiles?: string; title?: string; name?: string };
              if (obj?.smiles) return { smiles: obj.smiles, name: obj.title || obj.name };
            } catch {
              if (/^[A-Za-z0-9@+\-\[\]\(\)=#\\\/.%]+$/.test(val)) return { smiles: val };
            }
          }
        }
      }
      if (type === 'IEND') break;
      offset = dataStart + len + 4;
    }
  } catch {
    return null;
  }
  return null;
}

async function finalizeSmilesResult(
  rawSmiles: string,
  nameZh: string,
  confidence: 'high' | 'medium' | 'low',
  notes: string,
  engine: string
): Promise<OcsrRecognitionResult> {
  const cleaned = rawSmiles.trim().replace(/^["']|["']$/g, '');
  if (!cleaned) {
    throw new Error('未能提取有效 SMILES，请尝试裁剪更清晰的单一分子结构图。');
  }
  let molfile = '';
  try {
    molfile = await smilesTo2DMolfileWorker(cleaned);
  } catch (e) {
    throw new Error(
      `识别出的 SMILES「${cleaned}」未通过 OpenChemLib 合法性校验（${e instanceof Error ? e.message : '语法或价键错误'}），请重试或手工微调。`
    );
  }
  const [, graph] = await parseMolfileV2000(molfile, `ocsr-${Date.now()}`);
  const annotation = computeMolecularAnnotation(graph);
  return {
    smiles: cleaned,
    nameZh: (nameZh || annotation.iupacName || '图片识别分子').trim(),
    confidence,
    notes: notes.trim(),
    graph,
    annotation,
    engine,
  };
}

/**
 * L2: 调用免费公开 DECIMER 深度学习服务（零 API Key）
 */
export async function recognizeWithPublicDecimer(
  imageDataUrl: string
): Promise<OcsrRecognitionResult> {
  const embedded = extractEmbeddedStructureFromPng(imageDataUrl);
  if (embedded?.smiles) {
    return finalizeSmilesResult(
      embedded.smiles,
      embedded.name || 'Smart-PNG 还原分子',
      'high',
      '检测到 Carbene Smart-PNG 内嵌结构数据，已离线无损还原。',
      'Smart-PNG 离线无损还原'
    );
  }

  const { bytes, mime } = dataUrlToBytes(imageDataUrl);
  const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([ab], { type: mime });
  const form = new FormData();
  form.append('file', blob, `structure.${ext}`);

  let resp: Response;
  try {
    resp = await fetch(DECIMER_PUBLIC_ENDPOINT, {
      method: 'POST',
      body: form,
    });
  } catch (e) {
    throw new Error(
      `连接免费 DECIMER 公开服务失败（${e instanceof Error ? e.message : '网络或 CORS 受限'}）。桌面端可检查网络/代理，或切换为「自定义视觉大模型」。`
    );
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`DECIMER 服务返回 HTTP ${resp.status}：${errText.slice(0, 140) || '请稍后重试或切换为自定义视觉大模型'}`);
  }

  const rawText = (await resp.text()).trim();
  let smiles = rawText;
  if (rawText.startsWith('{')) {
    try {
      const obj = JSON.parse(rawText) as { smiles?: string; SMILES?: string; result?: string };
      smiles = String(obj.smiles || obj.SMILES || obj.result || '').trim();
    } catch {
      // keep raw
    }
  } else if (rawText.startsWith('"') && rawText.endsWith('"')) {
    try {
      smiles = String(JSON.parse(rawText)).trim();
    } catch {
      // keep raw
    }
  }

  return finalizeSmilesResult(
    smiles,
    '',
    'medium',
    '由耶拿大学开源 DECIMER 深度学习服务免费识别，已通过 OpenChemLib 确定性校验。',
    'DECIMER 公开服务 + OpenChemLib 校验'
  );
}

function extractJsonBlock(raw: string): Record<string, unknown> | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * L3: 调用已配置的多模态视觉 AI 模型识别图片中的化学结构
 */
export async function recognizeStructureFromImage(
  imageDataUrl: string,
  config: OcsrVisionConfig
): Promise<OcsrRecognitionResult> {
  const embedded = extractEmbeddedStructureFromPng(imageDataUrl);
  if (embedded?.smiles) {
    return finalizeSmilesResult(
      embedded.smiles,
      embedded.name || 'Smart-PNG 还原分子',
      'high',
      '检测到 Carbene Smart-PNG 内嵌结构数据，已离线无损还原。',
      'Smart-PNG 离线无损还原'
    );
  }

  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const model = config.model.trim();
  if (!baseUrl || !model) {
    throw new Error('请先在右侧「AI 助手」中配置支持视觉的多模态模型，或改用「免费公开 DECIMER」模式。');
  }

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim() || 'local'}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content:
            'You are a precise Optical Chemical Structure Recognition (OCSR) engine. Inspect the chemical structure image carefully and return ONLY a valid JSON object with keys: "smiles" (canonical SMILES with stereochemistry if visible), "nameZh" (Chinese chemical name), "confidence" ("high"|"medium"|"low"), and "notes" (brief note on functional groups or any ambiguous part). Do not include extra commentary outside JSON.',
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '请识别这张图片中的化学结构式，严格按 JSON 返回 canonical SMILES、中文名称、置信度与简短说明。务必检查所有环编号成对闭合。',
            },
            {
              type: 'image_url',
              image_url: { url: imageDataUrl },
            },
          ],
        },
      ],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`视觉模型请求失败 (HTTP ${resp.status})：${errText.slice(0, 180) || '请确认所选模型支持图片输入'}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJsonBlock(content);
  const rawSmiles = String(parsed?.smiles ?? '').trim();
  const confRaw = String(parsed?.confidence ?? 'medium').toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    confRaw === 'high' ? 'high' : confRaw === 'low' ? 'low' : 'medium';

  return finalizeSmilesResult(
    rawSmiles,
    String(parsed?.nameZh || '').trim(),
    confidence,
    String(parsed?.notes || '').trim(),
    `Vision AI (${model}) + OpenChemLib 校验`
  );
}
