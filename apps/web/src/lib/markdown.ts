import { marked } from 'marked';
import TurndownService from 'turndown';

marked.setOptions({
  gfm: true,
  breaks: false,
});

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

// Preserve TipTap TaskList items as GitHub-flavored Markdown checkboxes
turndown.addRule('taskListItem', {
  filter: (node) =>
    node.nodeName === 'LI' && node.getAttribute('data-type') === 'taskItem',
  replacement: (content, node) => {
    const el = node as HTMLElement;
    const checked = el.getAttribute('data-checked') === 'true';
    const clean = content.replace(/^\n+/, '').replace(/\n+$/, '').replace(/\n/gm, '\n  ');
    return `- [${checked ? 'x' : ' '}] ${clean}\n`;
  },
});

export function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return '<p></p>';
  const html = marked.parse(markdown, { async: false }) as string;
  // Convert GFM task list HTML to TipTap taskList structure
  return html
    .replace(/<ul>(\s*<li><input[^>]*type="checkbox")/g, '<ul data-type="taskList">$1')
    .replace(
      /<li><input checked="" disabled="" type="checkbox">\s*/g,
      '<li data-type="taskItem" data-checked="true"><p>'
    )
    .replace(
      /<li><input disabled="" type="checkbox">\s*/g,
      '<li data-type="taskItem" data-checked="false"><p>'
    );
}

export function htmlToMarkdown(html: string): string {
  if (!html || html === '<p></p>') return '';
  return turndown.turndown(html).trim();
}
