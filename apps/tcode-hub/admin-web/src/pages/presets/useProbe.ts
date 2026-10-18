import { useState } from "react";
import { describeError } from "../../api/describeError.js";
import { api } from "../../api/endpoints.js";
import type { ProbeModel, ProbeResult, ProviderPresetApiType } from "../../api/types.js";

interface ProbeInput {
  apiType: ProviderPresetApiType;
  baseUrl: string;
  /** 表单里新填的访问密钥；没有填写时为 null。 */
  apiKey: string | null;
  /** 沿用已保存配置的访问密钥时的配置 ID；只在地址未修改时才会被 Hub 接受。 */
  presetId: string | null;
}

export interface ProbeState {
  readonly running: boolean;
  /** 最近一次探测的结果（连不上、鉴权失败也是结果）。 */
  readonly result: ProbeResult | null;
  /** 请求本身被拒绝（地址不合法、已保存的密钥不能用于新地址等），没有产生探测结果。 */
  readonly error: string | null;
  /** 探测结果对应的协议或地址已被改动，不再代表当前表单。 */
  readonly stale: boolean;
  /** 探测成功且仍然有效时上游返回的模型，否则为空。 */
  readonly upstream: readonly ProbeModel[];
  run: () => void;
}

const NO_MODELS: readonly ProbeModel[] = [];

function targetKey(apiType: string, baseUrl: string): string {
  return `${apiType}\n${baseUrl.trim()}`;
}

/**
 * 点击触发的连通测试：只在点击时请求一次 Hub，不自动轮询，也不随表单输入重复探测。
 * 结果记录它对应的协议与地址，表单改动后标记为过期，避免把旧地址的模型列表当成当前服务的。
 */
export function useProbe({ apiType, baseUrl, apiKey, presetId }: ProbeInput): ProbeState {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [probedKey, setProbedKey] = useState("");

  const run = () => {
    const key = targetKey(apiType, baseUrl);
    setRunning(true);
    setError(null);
    api
      .probeProvider({
        apiType,
        baseUrl: baseUrl.trim(),
        ...(apiKey ? { apiKey } : {}),
        ...(!apiKey && presetId ? { presetId } : {}),
      })
      .then((next) => {
        setResult(next);
        setProbedKey(key);
      })
      .catch((cause: unknown) => {
        setResult(null);
        setError(describeError(cause));
      })
      .finally(() => setRunning(false));
  };

  const stale = result !== null && probedKey !== targetKey(apiType, baseUrl);
  const upstream = result?.ok && !stale ? result.models : NO_MODELS;
  return { running, result, error, stale, upstream, run };
}
