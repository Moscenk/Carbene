/**
 * 化学结构图片识别转换服务 (OCSR: Optical Chemical Structure Recognition)
 * 双引擎设计：
 * 1. 多模态视觉大模型通道（复用用户已在 AI 助手配置好的 OpenAI-compatible 接口，如 Gemini / GPT-4o / Qwen-VL / 本地 Ollama 视觉模型）
 *    将图片转为 SMILES 后，强制经 OpenChemLib 确定性解析校验与 2D 坐标重建，杜绝无效/幻觉 SMILES 静默上画布。
 * 2. 离线本地 DECIMER / MolScribe Python Sidecar 预留槽位（scripts/ocsr_sidecar.py）。
 */

import { computeMolecularAnnotation, type MolecularAnnotation } from '../kernel/condensedFormula';
import { parseMolfileV2000 } from '../kernel/kernelBridge';
import type { ChemGraph } from '../kernel/types';
import { smilesTo2DMolfileWorker } from './oclWorkerClient';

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
 * 调用已配置的多模态视觉 AI 模型识别图片中的化学结构，并由 OpenChemLib 确定性校验解析为可编辑 ChemGraph
 */
export async function recognizeStructureFromImage(
  imageDataUrl: string,
  config: OcsrVisionConfig
): Promise<OcsrRecognitionResult> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const model = config.model.trim();
  if (!baseUrl || !model) {
    throw new Error('请先在右侧「AI 助手」中配置支持视觉的多模态模型（如 Gemini、GPT-4o、Qwen-VL 或本地 Ollama qwen2.5vl）。');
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

  if (!rawSmiles) {
    throw new Error('视觉模型未能从图片中提取有效 SMILES，请尝试裁剪更清晰的单一分子结构图。');
  }

  // 强制经 OpenChemLib 确定性解析校验与 2D 坐标重建
  let molfile = '';
  try {
    molfile = await smilesTo2DMolfileWorker(rawSmiles);
  } catch (e) {
    throw new Error(
      `模型识别出的 SMILES「${rawSmiles}」未通过 OpenChemLib 化学合法性校验（${e instanceof Error ? e.message : '语法或价键错误'}），请重试或手工微调。`
    );
  }

  const [, graph] = await parseMolfileV2000(molfile, `ocsr-${Date.now()}`);
  const annotation = computeMolecularAnnotation(graph);
  const confRaw = String(parsed?.confidence ?? 'medium').toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    confRaw === 'high' ? 'high' : confRaw === 'low' ? 'low' : 'medium';

  return {
    smiles: rawSmiles,
    nameZh: String(parsed?.nameZh || annotation.iupacName || '图片识别分子').trim(),
    confidence,
    notes: String(parsed?.notes || '').trim(),
    graph,
    annotation,
    engine: `Vision AI (${model}) + OpenChemLib 校验`,
  };
}
