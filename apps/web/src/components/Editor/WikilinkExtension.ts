import { InputRule, mergeAttributes, Node } from '@tiptap/core';

export interface WikilinkOptions {
  onClickLink?: (target: string) => void;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wikilink: {
      insertWikilink: (attrs: { target: string; label?: string }) => ReturnType;
    };
  }
}

export const WikilinkExtension = Node.create<WikilinkOptions>({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return {
      onClickLink: undefined,
    };
  },

  addAttributes() {
    return {
      target: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-wikilink') ?? '',
        renderHTML: (attrs) => ({ 'data-wikilink': attrs.target }),
      },
      label: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-label') ?? el.textContent ?? '',
        renderHTML: (attrs) => ({ 'data-label': attrs.label || attrs.target }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wikilink]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = node.attrs.label || node.attrs.target;
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        class: 'wikilink-pill',
        title: `Abrir nota: ${node.attrs.target}`,
      }),
      label,
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('span');
      const target = String(node.attrs.target || '');
      const label = String(node.attrs.label || target);
      dom.className = 'wikilink-pill';
      dom.setAttribute('data-wikilink', target);
      dom.setAttribute('data-label', label);
      dom.setAttribute('title', `Abrir nota: ${target}`);
      dom.textContent = label;
      dom.contentEditable = 'false';

      dom.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.options.onClickLink?.(target);
      });

      return { dom };
    };
  },

  addCommands() {
    return {
      insertWikilink:
        (attrs) =>
        ({ chain }) =>
          chain()
            .insertContent([
              {
                type: this.name,
                attrs: {
                  target: attrs.target,
                  label: attrs.label || attrs.target,
                },
              },
              { type: 'text', text: ' ' },
            ])
            .run(),
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]$/,
        handler: ({ state, range, match }) => {
          const target = match[1]?.trim();
          const label = match[2]?.trim() || target;
          if (!target) return;
          const node = this.type.create({ target, label });
          state.tr.replaceWith(range.from, range.to, node);
        },
      }),
    ];
  },
});
