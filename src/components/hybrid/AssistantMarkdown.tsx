import { cjk } from '@streamdown/cjk';
import { code } from '@streamdown/code';
import { Streamdown, type Components } from 'streamdown/core';
import './AssistantMarkdown.css';

const plugins = { cjk, code };
const controls = { table: false, code: { copy: true, download: false } };
const translations = { copyCode: '复制代码', copied: '已复制' };

const components: Components = {
  strong: 'strong',
  // Model output can contain restored private data. Never fetch embedded URLs automatically.
  img: ({ alt }) => <span>{alt || '图片'}</span>,
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    ) : (
      <span>{children}</span>
    ),
};

interface AssistantMarkdownProps {
  content: string;
  streaming: boolean;
}

export function AssistantMarkdown({ content, streaming }: AssistantMarkdownProps) {
  return (
    <Streamdown
      className="chat-markdown"
      mode={streaming ? 'streaming' : 'static'}
      isAnimating={streaming}
      skipHtml
      components={components}
      plugins={plugins}
      controls={controls}
      translations={translations}
      lineNumbers={false}
    >
      {content}
    </Streamdown>
  );
}
