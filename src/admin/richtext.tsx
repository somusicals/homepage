/**
 * Texteditor (TipTap). Erlaubt nur, was die Website darstellt: Absätze, fett/kursiv, Zwischenüberschriften,
 * Listen, Zitate und Links. Der Server bereinigt das Ergebnis zusätzlich.
 */
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { LinkControl } from './fields';
import { Icon, Modal } from './ui';

type Props = { id: string; labelId: string; describedBy?: string; minimal?: boolean; value: string; onChange: (html: string) => void };

const clean = (html: string) => (/^<p>\s*<\/p>$/.test(html) ? '' : html);

export default function RichTextEditor({ id, labelId, describedBy, minimal = false, value, onChange }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastEmitted = useRef(value);
  const [, rerender] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState({ href: '', newTab: false });

  useEffect(() => {
    if (!host.current) return;
    const editor = new Editor({
      element: host.current,
      injectCSS: false,
      content: value || '',
      extensions: [
        StarterKit.configure({
          underline: false,
          code: minimal ? false : undefined,
          codeBlock: false,
          strike: minimal ? false : undefined,
          heading: minimal ? false : { levels: [2, 3, 4] },
          blockquote: minimal ? false : undefined,
          horizontalRule: minimal ? false : undefined,
          link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: null, target: null, class: null } },
        }),
      ],
      editorProps: {
        attributes: {
          id,
          class: 'rt-content',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-labelledby': labelId,
          ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        },
      },
      onUpdate: ({ editor: e }) => {
        const html = clean(e.getHTML());
        lastEmitted.current = html;
        onChangeRef.current(html);
      },
      onTransaction: () => rerender((n) => n + 1),
    });
    editorRef.current = editor;
    return () => {
      editor.destroy();
      editorRef.current = null;
    };
  }, []);

  // Von außen geänderter Inhalt (z. B. Version wiederhergestellt).
  // useLayoutEffect läuft direkt beim Rendern – ein useEffect käme erst nach dem Zeichnen und könnte
  // beim schnellen Tippen einen veralteten Stand zurückschreiben (verschluckte Buchstaben).
  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor || value === lastEmitted.current) return;
    lastEmitted.current = value;
    if ((value || '') === clean(editor.getHTML())) return;
    editor.commands.setContent(value || '', { emitUpdate: false });
  }, [value]);

  const editor = editorRef.current;
  const active = (name: string, attrs?: Record<string, unknown>) => Boolean(editor?.isActive(name, attrs));
  const run = (fn: (e: Editor) => void) => () => editor && fn(editor);

  const openLink = () => {
    if (!editor) return;
    const attrs = editor.getAttributes('link') as { href?: string; target?: string };
    setLink({ href: attrs.href ?? '', newTab: attrs.target === '_blank' });
    setLinkOpen(true);
  };
  const applyLink = () => {
    if (!editor) return;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!link.href) chain.unsetLink().run();
    else chain.setLink({ href: link.href, target: link.newTab ? '_blank' : null }).run();
    setLinkOpen(false);
  };

  type Btn = { icon: string; label: string; on?: boolean; action: () => void; disabled?: boolean };
  const buttons: (Btn | 'sep')[] = [
    { icon: 'bold', label: 'Fett', on: active('bold'), action: run((e) => e.chain().focus().toggleBold().run()) },
    { icon: 'italic', label: 'Kursiv', on: active('italic'), action: run((e) => e.chain().focus().toggleItalic().run()) },
    'sep',
    ...(!minimal
      ? ([
          { icon: 'heading-2', label: 'Zwischenüberschrift', on: active('heading', { level: 2 }), action: run((e) => e.chain().focus().toggleHeading({ level: 2 }).run()) },
          { icon: 'heading-3', label: 'Kleine Zwischenüberschrift', on: active('heading', { level: 3 }), action: run((e) => e.chain().focus().toggleHeading({ level: 3 }).run()) },
          'sep',
        ] as (Btn | 'sep')[])
      : []),
    { icon: 'list', label: 'Aufzählung', on: active('bulletList'), action: run((e) => e.chain().focus().toggleBulletList().run()) },
    { icon: 'list-ordered', label: 'Nummerierte Liste', on: active('orderedList'), action: run((e) => e.chain().focus().toggleOrderedList().run()) },
    ...(!minimal ? [{ icon: 'quote', label: 'Zitat', on: active('blockquote'), action: run((e) => e.chain().focus().toggleBlockquote().run()) } as Btn] : []),
    'sep',
    { icon: 'link', label: 'Link einfügen oder ändern', on: active('link'), action: openLink },
    { icon: 'unlink', label: 'Link entfernen', action: run((e) => e.chain().focus().extendMarkRange('link').unsetLink().run()), disabled: !active('link') },
    'sep',
    { icon: 'undo', label: 'Rückgängig', action: run((e) => e.chain().focus().undo().run()), disabled: !editor?.can().undo() },
    { icon: 'redo', label: 'Wiederholen', action: run((e) => e.chain().focus().redo().run()), disabled: !editor?.can().redo() },
  ];

  return (
    <div class="rt">
      <div class="rt-toolbar" role="toolbar" aria-label="Textformatierung" aria-controls={id}>
        {buttons.map((b, i) =>
          b === 'sep' ? (
            <span key={i} class="rt-sep" />
          ) : (
            <button
              key={b.icon}
              type="button"
              class="btn btn--icon btn--tiny btn--ghost"
              aria-label={b.label}
              title={b.label}
              aria-pressed={b.on === undefined ? undefined : b.on}
              disabled={b.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={b.action}
            >
              <Icon name={b.icon} />
            </button>
          ),
        )}
      </div>
      <div ref={host} class="rt-host" />
      <Modal
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title="Link"
        size="s"
        footer={
          <div class="modal-actions">
            <button type="button" class="btn" onClick={() => setLinkOpen(false)}>
              Abbrechen
            </button>
            <button type="button" class="btn btn--primary" onClick={applyLink}>
              Übernehmen
            </button>
          </div>
        }
      >
        <div class="fields">
          <div class="field">
            <label class="field-label" for={`${id}-link`}>
              Ziel
            </label>
            <span class="field-help" id={`${id}-link-help`}>
              Eigene Seite (z. B. /termine), Internetadresse (https://…), E-Mail (mailto:…) oder Datei. Leer = Link entfernen.
            </span>
            <LinkControl id={`${id}-link`} aria-describedby={`${id}-link-help`} value={link.href} onChange={(href) => setLink({ ...link, href })} />
          </div>
          <label class="check">
            <input type="checkbox" checked={link.newTab} onChange={(e) => setLink({ ...link, newTab: e.currentTarget.checked })} />
            <span>In neuem Tab öffnen</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
