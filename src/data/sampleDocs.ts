import type { RagDocumentInput } from '../kit/types';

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
