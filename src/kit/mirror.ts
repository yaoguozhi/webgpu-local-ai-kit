import type { MirrorPreset } from './types';

export function resolveMirrorSource(preset: MirrorPreset, customUrl = '') {
  const hosts = {
    modelscope: 'https://www.modelscope.cn',
    'hf-mirror': 'https://hf-mirror.com',
    huggingface: 'https://huggingface.co',
  };
  const host = preset === 'custom'
    ? customUrl.trim().replace(/\/+$/, '') || hosts.modelscope
    : hosts[preset];
  let modelScope = false;
  try {
    const url = new URL(host);
    modelScope = ['modelscope.cn', 'www.modelscope.cn'].includes(url.hostname);
  } catch {
    // The custom URL may be incomplete while the user is typing.
  }
  return modelScope
    ? { host: host.replace(/\/models$/, ''), pathTemplate: 'models/{model}/resolve/{revision}/', revision: 'master' }
    : { host, pathTemplate: '{model}/resolve/{revision}/', revision: 'main' };
}
