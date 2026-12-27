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

// Preserve TipTap Wikilink nodes as Obsidian-compatible [[wikilinks]]
turndown.addRule('wikilink', {
  filter: (node) =>
    node.nodeName === 'SPAN' && Boolean(node.getAttribute('data-wikilink')),
  replacement: (_content, node) => {
    const el = node as HTMLElement;
    const target = el.getAttribute('data-wikilink')?.trim() ?? '';
    const label = el.getAttribute('data-label')?.trim() ?? '';
    if (!target) return '';
    if (label && label !== target) {
      return `[[${target}|${label}]]`;
    }
    return `[[${target}]]`;
  },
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

function escapeAttr(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function replaceWikilinksInMarkdown(md: string): string {
  // Split around fenced code blocks and inline code so code examples stay untouched
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part; // code segment
      // Match both [[Target]] and Turndown-escaped \[\[Target\]\]
      return part.replace(
        /\\?\[\\?\[([^[\]|\\]+)(?:\\?\|([^[\]\\]+))?\\?\]\\?\]/g,
        (_m, rawTarget: string, rawLabel?: string) => {
          const target = rawTarget.trim();
          const label = (rawLabel ?? rawTarget).trim();
          return `<span data-wikilink="${escapeAttr(target)}" data-label="${escapeAttr(label)}">${escapeAttr(label)}</span>`;
        }
      );
    })
    .join('');
}

export function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return '<p></p>';
  const withWikilinks = replaceWikilinksInMarkdown(markdown);
  const html = marked.parse(withWikilinks, { async: false }) as string;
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
