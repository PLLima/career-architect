import { Keyboard } from 'lucide-react';
import { APP_VIEWS } from '../appViews';
import { isApplePlatform } from '../utils/platform';
import { DialogFrame } from './ui/DialogFrame';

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
        ['Page Down / Page Up', 'Move an enlarged page, then turn it'],
        ['+ / - / 0', 'Zoom an enlarged page in, out, or to 100%'],
      ],
    },
  ];
}

/** Lists the keyboard shortcuts, and turns the single-key ones on or off. */
export function ShortcutsDialog({ singleKeys, onSingleKeysChange, onClose }: ShortcutsDialogProps) {
  const apple = isApplePlatform();

  return (
    <DialogFrame icon={Keyboard} title="Keyboard shortcuts" closeLabel="Close" onClose={onClose}>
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
    </DialogFrame>
  );
}
