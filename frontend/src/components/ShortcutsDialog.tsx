import { X } from 'lucide-react';
import { APP_VIEWS } from '../appViews';
import { useDialog } from '../hooks/useDialog';
import { isApplePlatform } from '../utils/platform';

interface ShortcutsDialogProps {
  /** Whether the "/" and "?" keys are on. */
  singleKeys: boolean;
  onSingleKeysChange: (enabled: boolean) => void;
  onClose: () => void;
}

type Shortcut = readonly [keys: string, action: string];

function shortcutGroups(alt: string, ctrl: string): { title: string; shortcuts: Shortcut[] }[] {
  return [
    {
      title: 'Anywhere',
      shortcuts: [
        ...APP_VIEWS.map(({ label }, index): Shortcut => [`${alt}+${index + 1}`, `Open ${label}`]),
        ['/', 'Go to the search box'],
        ['?', 'Show this list'],
        ['Esc', 'Close the open dialog or list'],
      ],
    },
    {
      title: 'Writing',
      shortcuts: [
        [`${ctrl}+Enter`, 'Send notes, generate, or recompile the LaTeX'],
        [`${ctrl}+Z`, 'Undo'],
        [`${ctrl}+Shift+Z`, 'Redo'],
        [`${ctrl}+B`, 'Bold, in formatted fields'],
        [`${ctrl}+I`, 'Italic, in formatted fields'],
        [`${ctrl}+V`, 'Attach a copied image or file'],
      ],
    },
    {
      title: 'Tabs and enlarged pages',
      shortcuts: [
        ['← →', 'Previous or next'],
        ['Home / End', 'First or last'],
      ],
    },
  ];
}

/** Lists the keyboard shortcuts, and turns the single-key ones on or off. */
export function ShortcutsDialog({ singleKeys, onSingleKeysChange, onClose }: ShortcutsDialogProps) {
  const dialogRef = useDialog(onClose);
  const apple = isApplePlatform();

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
          <h2 id="shortcuts-title" className="cursor-text select-text text-sm font-semibold text-text-primary">
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-elevated hover:text-text-primary"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {shortcutGroups(apple ? '⌥' : 'Alt', apple ? '⌘' : 'Ctrl').map(({ title, shortcuts }) => (
            <section key={title} aria-label={title}>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                {title}
              </h3>
              <dl className="mt-1.5 space-y-1.5 text-xs">
                {shortcuts.map(([keys, action]) => (
                  <div key={keys} className="flex items-center justify-between gap-4">
                    <dt className="text-text-secondary">{action}</dt>
                    <dd>
                      <kbd className="whitespace-nowrap rounded-md border border-border-subtle bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-text-primary">
                        {keys}
                      </kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2 border-t border-border-subtle bg-surface-elevated/40 px-5 py-3 text-xs text-text-secondary">
          <input
            type="checkbox"
            checked={singleKeys}
            onChange={(event) => onSingleKeysChange(event.target.checked)}
            className="h-3.5 w-3.5 accent-accent"
          />
          Use the single-key shortcuts / and ?
        </label>
      </div>
    </div>
  );
}
