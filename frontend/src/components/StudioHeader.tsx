import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  FolderOpen,
  Keyboard,
  MinusCircle,
  RefreshCw,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  ComponentHealth,
  HealthResponse,
  LLMProvider,
} from '../api/types';
import { APP_VIEWS, type AppView } from '../appViews';
import { hasSettingsFolder, openSettingsFolder } from '../utils/desktopSettings';
import { errorMessage } from '../utils/errorMessage';
import { focusMainContent } from '../utils/mainContent';

interface StudioHeaderProps {
  health: HealthResponse | null;
  healthError: string | null;
  checkingHealth: boolean;
  provider: LLMProvider;
  onProviderChange: (provider: LLMProvider) => void;
  providerDisabled?: boolean;
  showProviderSwitcher?: boolean;
  onRefreshHealth: () => void;
  activeView?: AppView;
  onViewChange?: (view: AppView) => void;
  onOpenShortcuts?: () => void;
}

/**
 * Filter live backend component probes down to actionable failures for the
 * currently selected view and provider so unrelated optional tools do not raise noise.
 */
function getActiveHealthIssues(
  health: HealthResponse | null,
  provider: LLMProvider,
  aiViewActive: boolean,
): ComponentHealth[] {
  if (!health) {
    return [];
  }
  const components = health.components ?? [];
  if (components.length === 0) {
    if (!aiViewActive) {
      return [];
    }
    const fallbackIssues: ComponentHealth[] = [];
    if (!health.pdflatex_available) {
      fallbackIssues.push({
        id: 'pdflatex',
        name: 'pdflatex',
        status: 'error',
        detail:
          'The program that makes the PDFs is not installed. Install TeX Live or MacTeX.',
        required: true,
      });
    }
    if (provider === 'gemini' && health.gemini_configured === false) {
      fallbackIssues.push({
        id: 'gemini',
        name: 'Gemini API',
        status: 'error',
        detail: 'Cloud Mode is not set up: the API key is missing.',
        required: true,
      });
    }
    return fallbackIssues;
  }

  return components.filter((comp) => {
    if (comp.status === 'ok') {
      return false;
    }
    if (!aiViewActive) {
      return comp.id === 'mongodb';
    }
    if (comp.id === 'gemini' || comp.id === 'gemini_free') {
      return provider === 'gemini';
    }
    if (comp.id === 'ollama' || comp.id === 'tesseract') {
      return provider === 'ollama';
    }
    // Optional integrations (Cloudinary / GitHub) only flag an issue if configured
    // and actively failing, never when intentionally left unconfigured.
    if (comp.status === 'unconfigured') {
      return false;
    }
    return true;
  });
}

function StudioBrandIcon() {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      data-testid="studio-brand-icon"
      className="h-8 w-8 shrink-0 drop-shadow-xs"
    >
      <rect width="32" height="32" rx="7" fill="#a52834" />
      <rect x="7.5" y="5" width="17" height="22" rx="2.5" fill="#ffffff" />
      <rect x="10" y="8.4" width="7.8" height="2.2" rx="1" fill="#a52834" />
      <circle cx="20.6" cy="9.5" r="2.1" fill="#a52834" />
      <rect x="10" y="13.2" width="12" height="1.5" rx="0.75" fill="#2b3445" />
      <rect x="10" y="16" width="12" height="1.5" rx="0.75" fill="#2b3445" />
      <rect x="10" y="18.8" width="12" height="1.5" rx="0.75" fill="#2b3445" />
      <rect x="10" y="21.6" width="7.8" height="1.5" rx="0.75" fill="#2b3445" />
    </svg>
  );
}

function ComponentStatusIcon({ status }: { status: ComponentHealth['status'] }) {
  if (status === 'ok') {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />;
  }
  if (status === 'degraded') {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />;
  }
  if (status === 'error') {
    return <XCircle className="h-3.5 w-3.5 shrink-0 text-danger" />;
  }
  return <MinusCircle className="h-3.5 w-3.5 shrink-0 text-text-muted" />;
}

export function StudioHeader({
  health,
  healthError,
  checkingHealth,
  provider,
  onProviderChange,
  providerDisabled = false,
  showProviderSwitcher,
  onRefreshHealth,
  activeView,
  onViewChange,
  onOpenShortcuts,
}: StudioHeaderProps) {
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [settingsFolderError, setSettingsFolderError] = useState<string | null>(null);
  // Only the desktop app keeps its settings in a file the user fills in.
  const showSettingsFolder = hasSettingsFolder();
  const handleOpenSettingsFolder = () => {
    setSettingsFolderError(null);
    openSettingsFolder().catch((err: unknown) => {
      setSettingsFolderError(
        errorMessage(err, 'The settings folder could not be opened.'),
      );
    });
  };
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const aiControlsVisible =
    showProviderSwitcher ??
    (activeView === undefined ||
      activeView === 'studio' ||
      activeView === 'intake');
  const geminiConfigured = health?.gemini_configured ?? false;
  const activeIssues = getActiveHealthIssues(
    health,
    provider,
    aiControlsVisible,
  );
  const isOffline = health === null && !checkingHealth;
  const hasProblem = isOffline || activeIssues.length > 0;
  const hasHardError =
    isOffline || activeIssues.some((item) => item.status === 'error');

  useEffect(() => {
    if (!hasProblem) {
      setDiagnosticsOpen(false);
    }
  }, [hasProblem]);

  useEffect(() => {
    if (!diagnosticsOpen) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        setDiagnosticsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDiagnosticsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [diagnosticsOpen]);

  const cloudBtnDisabled =
    providerDisabled || (health !== null && !geminiConfigured);
  const cloudTitle =
    health !== null && !geminiConfigured
      ? 'Cloud Mode is not set up yet. The README explains how.'
      : `Cloud AI mode (${health?.gemini_model ?? 'default cloud model'}) with local PII Shield and web grounding`;
  const localModelSummary =
    health?.ollama_coder_model &&
    health.ollama_coder_model !== health?.ollama_model
      ? `${health?.ollama_model ?? 'local reasoner'} / ${health.ollama_coder_model}`
      : health?.ollama_model ?? 'local model';
  const localTitle = `Offline Local mode (${localModelSummary}, ${health?.ollama_num_ctx ?? 8192} ctx)`;

  // The view's name as in the navigation; the Main Menu gives the app's instead.
  const viewName = APP_VIEWS.find((view) => view.id === (activeView ?? 'studio'))?.label;
  const mode = provider === 'gemini' ? 'Cloud Mode' : 'Local Mode';
  const viewSubtitle =
    activeView === 'home'
      ? 'Career Architect'
      : aiControlsVisible
        ? `${viewName} • ${mode}`
        : viewName;

  const issueLabel = isOffline
    ? 'Offline'
    : activeIssues.length === 1
      ? `1 issue: ${activeIssues[0].name}`
      : `${activeIssues.length} system issues`;

  const componentsToDisplay: ComponentHealth[] = health?.components?.length
    ? health.components
    : activeIssues;

  return (
    // Three columns (1fr | auto | 1fr) keep the view switcher centered in the
    // window whatever the widths of the brand block and the right-hand controls.
    // Labels give way to icons as the window narrows, all but the current one first, and below `sm` the blocks
    // wrap onto a second line, so that nothing ever overlaps.
    <header
      data-testid="studio-header"
      className="relative flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-panel px-3 py-2 sm:grid sm:h-14 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-4 sm:py-0"
    >
      <button
        type="button"
        onClick={focusMainContent}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </button>
      <div className="flex min-w-0 max-w-full items-center gap-2.5 justify-self-start sm:gap-3">
        <StudioBrandIcon />
        <div className="min-w-0 max-sm:sr-only">
          <div className="flex items-center gap-1.5">
            <h1 className="cursor-text select-text truncate text-sm font-semibold tracking-tight text-text-primary">
              Resume &amp; Cover Letter Architect
            </h1>
            <span
              data-testid="app-version-badge"
              className="hidden cursor-text select-text rounded-full border border-border-subtle bg-surface-elevated px-1.5 py-0.2 font-mono text-[10px] font-medium text-text-muted lg:inline-flex"
            >
              v{__APP_VERSION__}
            </span>
          </div>
          <p className="cursor-text select-text truncate text-[11px] text-text-muted">
            {viewSubtitle}
          </p>
        </div>
      </div>

      {activeView && onViewChange && (
        <nav
          aria-label="Primary app navigation"
          className="inline-flex shrink-0 items-center justify-self-center rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
        >
          {APP_VIEWS.map((item, index) => {
            const Icon = item.icon;
            const isCurrent = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-current={isCurrent ? 'page' : undefined}
                aria-keyshortcuts={`Alt+${index + 1}`}
                title={item.label}
                onClick={() => onViewChange(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  isCurrent
                    ? 'cursor-default bg-accent text-white shadow-xs'
                    : 'cursor-pointer text-text-secondary hover:text-text-primary'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className={isCurrent ? 'hidden lg:inline' : 'hidden min-[1360px]:inline'}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      <div
        className="flex min-w-0 max-w-full items-center gap-1.5 justify-self-end sm:col-start-3 sm:gap-2"
        ref={popoverRef}
      >
        {aiControlsVisible && (
          <div
            role="group"
            aria-label="Execution mode"
            className="inline-flex shrink-0 items-center rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
          >
            <button
              type="button"
              disabled={cloudBtnDisabled}
              aria-label="Cloud"
              aria-pressed={provider === 'gemini'}
              title={cloudTitle}
              onClick={() => onProviderChange('gemini')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                provider === 'gemini'
                  ? 'cursor-default bg-accent text-white shadow-xs'
                  : 'cursor-pointer text-text-secondary enabled:hover:text-text-primary'
              }`}
            >
              <Cloud className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Cloud</span>
            </button>
            <button
              type="button"
              disabled={providerDisabled}
              aria-label="Local"
              aria-pressed={provider === 'ollama'}
              title={localTitle}
              onClick={() => onProviderChange('ollama')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                provider === 'ollama'
                  ? 'cursor-default bg-accent text-white shadow-xs'
                  : 'cursor-pointer text-text-secondary enabled:hover:text-text-primary'
              }`}
            >
              <Cpu className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Local</span>
            </button>
          </div>
        )}

        {hasProblem && (
          <>
            <button
              type="button"
              ref={triggerRef}
              data-testid="system-diagnostics-trigger"
              aria-haspopup="dialog"
              aria-expanded={diagnosticsOpen}
              aria-label={`Inspect system diagnostics: ${issueLabel}`}
              title={
                isOffline
                  ? 'See why the app is offline'
                  : 'See what is not working'
              }
              onClick={() => setDiagnosticsOpen((prev) => !prev)}
              className={`inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                hasHardError
                  ? 'border-red-500/35 bg-red-500/10 text-danger hover:bg-red-500/15'
                  : 'border-amber-500/35 bg-amber-500/10 text-warning hover:bg-amber-500/15'
              }`}
            >
              {isOffline ? (
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden truncate lg:inline">
                {issueLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={onRefreshHealth}
              disabled={checkingHealth}
              aria-label="Check the connections again"
              title="Check the connections again"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated text-text-secondary transition-colors enabled:hover:text-text-primary disabled:cursor-wait disabled:opacity-45"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`}
              />
            </button>
          </>
        )}

        {onOpenShortcuts && (
          <button
            type="button"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            onClick={onOpenShortcuts}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated text-text-secondary transition-colors hover:text-text-primary"
          >
            <Keyboard aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        )}

        {diagnosticsOpen && hasProblem && (
          <div
            role="dialog"
            aria-label="System Diagnostics"
            data-testid="system-diagnostics-popover"
            className="absolute top-full right-3 z-40 max-h-[calc(100vh-7rem)] overflow-y-auto w-[min(24rem,calc(100vw-1.5rem))] rounded-xl border border-border-subtle bg-surface-panel p-3 shadow-xl sm:right-4"
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
              <div>
                <h2 className="cursor-text select-text text-xs font-semibold text-text-primary">
                  System Diagnostics
                </h2>
                <p className="cursor-text select-text text-[11px] text-text-muted">
                  What the app needs, checked just now
                </p>
              </div>
              <button
                type="button"
                aria-label="Close diagnostics"
                onClick={() => {
                  setDiagnosticsOpen(false);
                  triggerRef.current?.focus();
                }}
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-elevated hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {isOffline ? (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-danger">
                <p className="cursor-text select-text font-semibold">
                  The background service is not running
                </p>
                <p className="mt-1 cursor-text select-text text-[11px] opacity-90">
                  {healthError ?? 'Restart Career Architect, then check again.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {componentsToDisplay.map((comp) => (
                  <li
                    key={comp.id}
                    className="flex items-start gap-2 rounded-lg border border-border-subtle/70 bg-surface-elevated/60 px-2.5 py-2 text-xs"
                  >
                    <ComponentStatusIcon status={comp.status} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="cursor-text select-text font-medium text-text-primary">
                          {comp.name}
                        </span>
                        <span
                          className={`cursor-text select-text rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            comp.status === 'ok'
                              ? 'bg-emerald-500/15 text-success'
                              : comp.status === 'degraded'
                                ? 'bg-amber-500/15 text-warning'
                                : comp.status === 'error'
                                  ? 'bg-red-500/15 text-danger'
                                  : 'bg-surface-panel text-text-muted'
                          }`}
                        >
                          {comp.status}
                        </span>
                      </div>
                      <p className="mt-0.5 cursor-text select-text text-[11px] leading-snug text-text-muted">
                        {comp.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {showSettingsFolder && (
              <p className="mt-2.5 cursor-text select-text text-[11px] leading-snug text-text-muted">
                To set up the database or Cloud Mode, fill in the settings file, save it,
                and restart Career Architect.
              </p>
            )}
            {settingsFolderError && (
              <p
                role="alert"
                className="mt-1.5 cursor-text select-text text-[11px] leading-snug text-danger"
              >
                {settingsFolderError}
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap justify-end gap-2 border-t border-border-subtle pt-2">
              {showSettingsFolder && (
                <button
                  type="button"
                  onClick={handleOpenSettingsFolder}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-primary hover:border-accent/50"
                >
                  <FolderOpen aria-hidden="true" className="h-3 w-3" />
                  Open settings folder
                </button>
              )}
              <button
                type="button"
                disabled={checkingHealth}
                onClick={onRefreshHealth}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-primary enabled:hover:border-accent/50 disabled:cursor-wait disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3 w-3 ${checkingHealth ? 'animate-spin' : ''}`}
                />
                {checkingHealth ? 'Checking...' : 'Check again'}
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
