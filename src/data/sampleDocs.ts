import type { RagDocumentInput, RetrievalCase } from '../kit/types';

const SAMPLE_DOC_MODULES = import.meta.glob<string>('../../sample-docs/*.{md,txt}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export const SAMPLE_DOCS: RagDocumentInput[] = Object.entries(SAMPLE_DOC_MODULES)
  .sort(([pathA], [pathB]) => pathA.localeCompare(pathB))
  .map(([filePath, content]) => {
    const fileName = filePath.split('/').pop() ?? filePath;
    return {
      id: `sample_${fileName}`,
      title: fileName,
      content,
    };
  });

const questions = [
  ['01', '发布后网关错误激增，多久要切回上一版？', '3 分钟内'],
  ['02', '电脑没有可用的 GPU 时，向量计算走什么后端？', 'WASM CPU 执行'],
  ['03', '用户交互的 INP 性能门槛是多少？', '180 ms'],
  ['04', '怎样避免工作区里的 React 被安装两份？', 'pnpm.overrides'],
  ['05', '页面第一次绘制前怎么避免亮色闪屏？', 'data-theme="dark"'],
  ['06', '错误码 ERR_CTX_41305 应该怎样重试？', 'Top 2'],
  ['07', '准备并购的内部纪要属于哪类数据？', '未公开经营机密'],
  ['08', '下载离线模型前要留出多少存储空间？', '1.5 倍'],
  ['09', '跨线程怎样传大块浮点向量才能避免拷贝？', 'Transferable'],
  ['10', '遇到 P0 故障，值班工程师多快要接警？', '5 分钟内'],
  ['11', '桌面应用更新包签名采用什么算法？', 'Ed25519'],
  ['12', '断网后重新同步，退避最多等多久？', '30s'],
  ['13', '系统准备执行扣费时应如何向用户确认？', '操作确认卡片'],
  ['14', '出现零日漏洞时，用什么清单查找受影响的系统？', '软件物料清单'],
  ['15', '黄金评测集中的拒答样本占多少？', '拒答与防幻觉负样本'],
] as const;

export const RETRIEVAL_CASES: RetrievalCase[] = questions.flatMap(([prefix, question, expectedText]) => {
  const doc = SAMPLE_DOCS.find(item => item.title.startsWith(prefix + '-'));
  if (!doc?.id || !doc.content.includes(expectedText)) return [];
  return [{ question, expectedDocId: doc.id, expectedText }];
});
