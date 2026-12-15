import {
  Activity,
  BarChart3,
  BookOpen,
  Brain,
  Briefcase,
  Building2,
  Calculator,
  CheckCircle2,
  Cloud,
  Code,
  Code2,
  Compass,
  Cpu,
  Database,
  FileCode2,
  Flame,
  FolderCode,
  Gauge,
  GitBranch,
  Globe,
  GraduationCap,
  HardDrive,
  HeartHandshake,
  KeyRound,
  Laptop,
  Layers,
  LayoutDashboard,
  Lightbulb,
  LineChart,
  Link2,
  Lock,
  MapPin,
  MessageSquare,
  Microscope,
  Monitor,
  Network,
  Orbit,
  Package,
  Palette,
  PieChart,
  Plug,
  Radio,
  Rocket,
  Scale,
  Server,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Star,
  Target,
  Terminal,
  TestTube,
  TrendingUp,
  Trophy,
  Users,
  Workflow,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export interface IconOption {
  name: string;
  label: string;
  icon: LucideIcon;
  keywords: string;
}

export const FOCUS_AREA_ICONS: IconOption[] = [
  { name: 'brain', label: 'Brain', icon: Brain, keywords: 'ai ml intelligence' },
  { name: 'code', label: 'Code', icon: Code, keywords: 'programming software dev' },
  { name: 'code-2', label: 'Code 2', icon: Code2, keywords: 'software engineering' },
  { name: 'server', label: 'Server', icon: Server, keywords: 'architecture backend cloud' },
  { name: 'cpu', label: 'CPU', icon: Cpu, keywords: 'hardware embedded low-level' },
  { name: 'database', label: 'Database', icon: Database, keywords: 'sql nosql mongo data' },
  { name: 'cloud', label: 'Cloud', icon: Cloud, keywords: 'gcp aws infrastructure' },
  { name: 'terminal', label: 'Terminal', icon: Terminal, keywords: 'cli linux shell' },
  { name: 'layers', label: 'Layers', icon: Layers, keywords: 'full-stack architecture' },
  { name: 'shield', label: 'Shield', icon: Shield, keywords: 'security safety verification' },
  { name: 'lock', label: 'Lock', icon: Lock, keywords: 'privacy security crypto' },
  { name: 'network', label: 'Network', icon: Network, keywords: 'distributed graph systems' },
  { name: 'workflow', label: 'Workflow', icon: Workflow, keywords: 'pipelines automation' },
  { name: 'git-branch', label: 'Git Branch', icon: GitBranch, keywords: 'git devops' },
  { name: 'bar-chart-3', label: 'Bar Chart', icon: BarChart3, keywords: 'analytics quant data' },
  { name: 'line-chart', label: 'Line Chart', icon: LineChart, keywords: 'finance forecast time-series' },
  { name: 'trending-up', label: 'Trending Up', icon: TrendingUp, keywords: 'quant risk finance' },
  { name: 'pie-chart', label: 'Pie Chart', icon: PieChart, keywords: 'metrics statistics' },
  { name: 'calculator', label: 'Calculator', icon: Calculator, keywords: 'math quantitative' },
  { name: 'activity', label: 'Activity', icon: Activity, keywords: 'telemetry real-time signal' },
  { name: 'gauge', label: 'Gauge', icon: Gauge, keywords: 'performance latency' },
  { name: 'zap', label: 'Zap', icon: Zap, keywords: 'speed energy optimization' },
  { name: 'sparkles', label: 'Sparkles', icon: Sparkles, keywords: 'ai genai innovation' },
  { name: 'rocket', label: 'Rocket', icon: Rocket, keywords: 'launch startup product' },
  { name: 'wrench', label: 'Wrench', icon: Wrench, keywords: 'engineering tooling' },
  { name: 'settings', label: 'Settings', icon: Settings, keywords: 'systems configuration' },
  { name: 'hard-drive', label: 'Hard Drive', icon: HardDrive, keywords: 'storage memory' },
  { name: 'globe', label: 'Globe', icon: Globe, keywords: 'web international' },
  { name: 'laptop', label: 'Laptop', icon: Laptop, keywords: 'desktop client' },
  { name: 'monitor', label: 'Monitor', icon: Monitor, keywords: 'ui display frontend' },
  { name: 'smartphone', label: 'Smartphone', icon: Smartphone, keywords: 'mobile android ios' },
  { name: 'layout-dashboard', label: 'Dashboard', icon: LayoutDashboard, keywords: 'ui analytics' },
  { name: 'file-code-2', label: 'File Code', icon: FileCode2, keywords: 'latex source' },
  { name: 'folder-code', label: 'Folder Code', icon: FolderCode, keywords: 'repo projects' },
  { name: 'package', label: 'Package', icon: Package, keywords: 'library sdk' },
  { name: 'plug', label: 'Plug', icon: Plug, keywords: 'api integrations' },
  { name: 'radio', label: 'Radio', icon: Radio, keywords: 'iot mqtt wireless' },
  { name: 'orbit', label: 'Orbit', icon: Orbit, keywords: 'aerospace robotics' },
  { name: 'microscope', label: 'Microscope', icon: Microscope, keywords: 'research science' },
  { name: 'test-tube', label: 'Test Tube', icon: TestTube, keywords: 'testing experiments' },
  { name: 'book-open', label: 'Book Open', icon: BookOpen, keywords: 'education study' },
  { name: 'graduation-cap', label: 'Graduation', icon: GraduationCap, keywords: 'academic university' },
  { name: 'briefcase', label: 'Briefcase', icon: Briefcase, keywords: 'work career business' },
  { name: 'building-2', label: 'Building', icon: Building2, keywords: 'enterprise corporate' },
  { name: 'users', label: 'Users', icon: Users, keywords: 'team leadership' },
  { name: 'heart-handshake', label: 'Handshake', icon: HeartHandshake, keywords: 'volunteering mentoring' },
  { name: 'trophy', label: 'Trophy', icon: Trophy, keywords: 'awards hackathon' },
  { name: 'target', label: 'Target', icon: Target, keywords: 'strategy focus' },
  { name: 'compass', label: 'Compass', icon: Compass, keywords: 'navigation direction' },
  { name: 'lightbulb', label: 'Lightbulb', icon: Lightbulb, keywords: 'ideas design' },
  { name: 'palette', label: 'Palette', icon: Palette, keywords: 'design creative' },
  { name: 'scale', label: 'Scale', icon: Scale, keywords: 'risk compliance law' },
  { name: 'check-circle-2', label: 'Check', icon: CheckCircle2, keywords: 'verification qa' },
  { name: 'key-round', label: 'Key', icon: KeyRound, keywords: 'auth cryptography' },
  { name: 'link-2', label: 'Link', icon: Link2, keywords: 'integration web' },
  { name: 'map-pin', label: 'Map Pin', icon: MapPin, keywords: 'location geo' },
  { name: 'message-square', label: 'Message', icon: MessageSquare, keywords: 'nlp chat communication' },
  { name: 'flame', label: 'Flame', icon: Flame, keywords: 'energy passion' },
  { name: 'star', label: 'Star', icon: Star, keywords: 'highlight excellence' },
];

const ICON_BY_KEY = new Map<string, LucideIcon>(
  FOCUS_AREA_ICONS.map((entry) => [entry.name, entry.icon]),
);

/**
 * Normalize either kebab-case (`bar-chart-3`, `brain`) or PascalCase (`BarChart3`, `Brain`)
 * to canonical lowercase kebab-case stored in MongoDB.
 */
export function normalizeLucideIconKey(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) {
    return 'code';
  }
  return cleaned
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();
}

export function resolveLucideIcon(name: string | null | undefined): LucideIcon {
  const norm = normalizeLucideIconKey(name);
  return ICON_BY_KEY.get(norm) ?? ICON_BY_KEY.get(norm.replace(/-/g, '')) ?? Code;
}
