/// <reference types="vite/client" />

declare module 'virtual:webllm-catalog' {
  import type { WebLLMModelSummary } from './kit/types';
  export const LIGHTWEIGHT_WEBLLM_MODELS: WebLLMModelSummary[];
}
