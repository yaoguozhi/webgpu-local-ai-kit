import type { ComputeTier, HardwareCapabilities } from './types';

interface MinimalGPUAdapter {
  features?: { has: (feature: string) => boolean };
  limits?: {
    maxBufferSize?: number;
    maxStorageBufferBindingSize?: number;
    maxComputeWorkgroupsPerDimension?: number;
  };
  info?: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
    isFallbackAdapter?: boolean;
  };
  requestAdapterInfo?: () => Promise<{
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  }>;
}

// Minimal valid WebAssembly module containing a v128 (SIMD) instruction: () -> v128
const WASM_SIMD_PROBE_BYTES = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0,
  1, 5, 1, 96, 0, 1, 123,
  3, 2, 1, 0,
  10, 8, 1, 6, 0, 65, 0, 253, 15, 11,
]);

export function detectWasmSimd(): boolean {
  try {
    if (typeof WebAssembly === 'undefined' || typeof WebAssembly.validate !== 'function') {
      return false;
    }
    return WebAssembly.validate(WASM_SIMD_PROBE_BYTES);
  } catch {
    return false;
  }
}

export async function probeHardwareCapabilities(): Promise<HardwareCapabilities> {
  const notes: string[] = [];
  const wasmSimdSupported = detectWasmSimd();
  const crossOriginIsolated =
    typeof globalThis !== 'undefined' && Boolean(globalThis.crossOriginIsolated);
  const opfsSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.storage?.getDirectory);
  const cacheApiSupported = typeof caches !== 'undefined';

  if (!crossOriginIsolated) {
    notes.push(
      '当前页面未开启 Cross-Origin Isolation（COOP/COEP），多线程 WASM 降级将退化为单线程。'
    );
  }

  const gpuApi =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as {
          gpu?: { requestAdapter: () => Promise<MinimalGPUAdapter | null> };
        }).gpu
      : undefined;

  if (!gpuApi || typeof gpuApi.requestAdapter !== 'function') {
    notes.push('当前浏览器或运行上下文不支持 WebGPU (navigator.gpu 不可用)。');
    return {
      webgpuSupported: false,
      shaderF16Supported: false,
      wasmSimdSupported,
      crossOriginIsolated,
      opfsSupported,
      cacheApiSupported,
      recommendedTier: wasmSimdSupported ? 'wasm-fallback' : 'cloud-only',
      adapterInfo: null,
      limits: null,
      notes,
    };
  }

  try {
    const adapter = await gpuApi.requestAdapter();
    if (!adapter) {
      notes.push('浏览器暴露了 navigator.gpu，但未能获取到可用 GPU 适配器（可能被驱动黑名单或省电策略拦截）。');
      return {
        webgpuSupported: false,
        shaderF16Supported: false,
        wasmSimdSupported,
        crossOriginIsolated,
        opfsSupported,
        cacheApiSupported,
        recommendedTier: wasmSimdSupported ? 'wasm-fallback' : 'cloud-only',
        adapterInfo: null,
        limits: null,
        notes,
      };
    }

    const shaderF16Supported = Boolean(adapter.features?.has('shader-f16'));
    const rawInfo =
      adapter.info ?? (await adapter.requestAdapterInfo?.().catch(() => undefined));

    const maxBufferSizeMB = adapter.limits?.maxBufferSize
      ? Math.round(adapter.limits.maxBufferSize / (1024 * 1024))
      : undefined;
    const maxStorageBufferBindingSizeMB = adapter.limits?.maxStorageBufferBindingSize
      ? Math.round(adapter.limits.maxStorageBufferBindingSize / (1024 * 1024))
      : undefined;

    if (!shaderF16Supported) {
      notes.push('当前 GPU 不支持 shader-f16 扩展，大模型推理将使用 fp32 或量化替代内核（显存占用更高）。');
    }
    if (maxBufferSizeMB !== undefined && maxBufferSizeMB < 512) {
      notes.push(`maxBufferSize 仅 ${maxBufferSizeMB} MB，建议只运行百 MB 级专精小模型或 0.5B 参数级别模型。`);
    }
    if (rawInfo && 'isFallbackAdapter' in rawInfo && rawInfo.isFallbackAdapter) {
      notes.push('检测到软件回退适配器（Fallback Adapter），实际算力较低，建议路由到云端或轻量任务。');
    }

    const recommendedTier: ComputeTier = shaderF16Supported ? 'webgpu-fp16' : 'webgpu-fp32';

    return {
      webgpuSupported: true,
      shaderF16Supported,
      wasmSimdSupported,
      crossOriginIsolated,
      opfsSupported,
      cacheApiSupported,
      recommendedTier,
      adapterInfo: rawInfo
        ? {
            vendor: rawInfo.vendor,
            architecture: rawInfo.architecture,
            device: rawInfo.device,
            description: rawInfo.description,
            isFallbackAdapter:
              'isFallbackAdapter' in rawInfo ? Boolean(rawInfo.isFallbackAdapter) : undefined,
          }
        : null,
      limits: {
        maxBufferSizeMB,
        maxStorageBufferBindingSizeMB,
        maxComputeWorkgroupsPerDimension: adapter.limits?.maxComputeWorkgroupsPerDimension,
      },
      notes,
    };
  } catch (err) {
    notes.push(`WebGPU 适配器探测异常：${err instanceof Error ? err.message : String(err)}`);
    return {
      webgpuSupported: false,
      shaderF16Supported: false,
      wasmSimdSupported,
      crossOriginIsolated,
      opfsSupported,
      cacheApiSupported,
      recommendedTier: wasmSimdSupported ? 'wasm-fallback' : 'cloud-only',
      adapterInfo: null,
      limits: null,
      notes,
    };
  }
}
