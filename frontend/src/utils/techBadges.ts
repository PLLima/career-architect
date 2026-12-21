/**
 * shields.io badges for the profile README: brand colors and logos of the
 * skills people list most. A skill without an entry gets a neutral badge.
 */

/** Groups of the README's "Technical Arsenal". */
export type BadgeGroup = 'languages' | 'ai' | 'systems';

interface TechBrand {
  label: string;
  color: string;
  group: BadgeGroup;
  /** A logo name shields.io serves; left out when it has none. */
  logo?: string;
  logoColor?: string;
}

const NEUTRAL_COLOR = '475569';

function brand(
  label: string,
  color: string,
  group: BadgeGroup,
  logo?: string,
  logoColor = 'white',
): TechBrand {
  return { label, color, group, logo, logoColor };
}

/** Keyed by `brandKey` of every name the skill goes by. */
const BRANDS: Record<string, TechBrand> = {
  python: brand('Python', '3776AB', 'languages', 'python'),
  'c++': brand('C++', '00599C', 'languages', 'cplusplus'),
  c: brand('C', 'A8B9CC', 'languages', 'c'),
  'c#': brand('C#', '239120', 'languages', 'dotnet'),
  java: brand('Java', 'ED8B00', 'languages', 'openjdk'),
  javascript: brand('JavaScript', 'F7DF1E', 'languages', 'javascript', 'black'),
  typescript: brand('TypeScript', '007ACC', 'languages', 'typescript'),
  html: brand('HTML', 'E34F26', 'languages', 'html5'),
  css: brand('CSS', '663399', 'languages', 'css'),
  sql: brand('SQL', '4479A1', 'languages', 'mysql'),
  kotlin: brand('Kotlin', '7F52FF', 'languages', 'kotlin'),
  rust: brand('Rust', '000000', 'languages', 'rust'),
  xgboost: brand('XGBoost', '1793D1', 'ai'),
  lightgbm: brand('LightGBM', NEUTRAL_COLOR, 'ai'),
  catboost: brand('CatBoost', 'FFCC00', 'ai'),
  autogluon: brand('AutoGluon', NEUTRAL_COLOR, 'ai'),
  pandas: brand('Pandas', '150458', 'ai', 'pandas'),
  numpy: brand('NumPy', '013243', 'ai', 'numpy'),
  'scikit-learn': brand('Scikit-Learn', 'F7931E', 'ai', 'scikitlearn'),
  pytorch: brand('PyTorch', 'EE4C2C', 'ai', 'pytorch'),
  tensorflow: brand('TensorFlow', 'FF6F00', 'ai', 'tensorflow'),
  streamlit: brand('Streamlit', 'FF4B4B', 'ai', 'streamlit'),
  ollama: brand('Ollama', '000000', 'ai', 'ollama'),
  'openai api': brand('OpenAI API', '412991', 'ai'),
  'vertex ai': brand('Vertex AI', '4285F4', 'ai', 'googlecloud'),
  'gemini ai': brand('Gemini AI', '8E75B2', 'ai', 'googlegemini'),
  'machine learning': brand('Machine Learning', '0F766E', 'ai'),
  'next.js': brand('Next.js', '000000', 'systems', 'nextdotjs'),
  react: brand('React', '20232A', 'systems', 'react', '61DAFB'),
  flask: brand('Flask', '000000', 'systems', 'flask'),
  fastapi: brand('FastAPI', '009688', 'systems', 'fastapi'),
  'node.js': brand('Node.js', '339933', 'systems', 'nodedotjs'),
  'tailwind css': brand('Tailwind CSS', '06B6D4', 'systems', 'tailwindcss'),
  'prisma orm': brand('Prisma', '2D3748', 'systems', 'prisma'),
  prisma: brand('Prisma', '2D3748', 'systems', 'prisma'),
  heroui: brand('HeroUI', '000000', 'systems', 'heroui'),
  vite: brand('Vite', '646CFF', 'systems', 'vite'),
  vitest: brand('Vitest', '6E9F18', 'systems', 'vitest'),
  tauri: brand('Tauri', '24C8DB', 'systems', 'tauri'),
  mongodb: brand('MongoDB', '47A248', 'systems', 'mongodb'),
  postgresql: brand('PostgreSQL', '4169E1', 'systems', 'postgresql'),
  docker: brand('Docker', '2496ED', 'systems', 'docker'),
  git: brand('Git', 'F05032', 'systems', 'git'),
  jira: brand('Jira', '0052CC', 'systems', 'jira'),
  latex: brand('LaTeX', '008080', 'systems', 'latex'),
  matlab: brand('MATLAB', '0076A8', 'systems'),
  'google cloud platform': brand('Google Cloud', '4285F4', 'systems', 'googlecloud'),
  'google cloud': brand('Google Cloud', '4285F4', 'systems', 'googlecloud'),
  linux: brand('Linux', 'FCC624', 'systems', 'linux', 'black'),
  ubuntu: brand('Ubuntu', 'E95420', 'systems', 'ubuntu'),
  mqtt: brand('MQTT', '660066', 'systems', 'mqtt'),
  opengl: brand('OpenGL', '5586A4', 'systems', 'opengl'),
  unity: brand('Unity', '000000', 'systems', 'unity'),
  arduino: brand('Arduino', '00878F', 'systems', 'arduino'),
  'android development': brand('Android', '3DDC84', 'systems', 'android', 'black'),
  'android studio': brand('Android Studio', '3DDC84', 'systems', 'androidstudio', 'black'),
  stm32: brand('STM32', '03234B', 'systems', 'stmicroelectronics'),
  'ros noetic': brand('ROS Noetic', '22314E', 'systems', 'ros'),
  ros: brand('ROS', '22314E', 'systems', 'ros'),
  gazebo: brand('Gazebo', 'F58113', 'systems'),
  px4: brand('PX4', NEUTRAL_COLOR, 'systems'),
  'formal verification': brand('Formal Verification', '334155', 'systems'),
};

function brandKey(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .toLowerCase();
}

/** A name and what it says in final parentheses: "Agile (Jira)" gives "Agile" and "Jira". */
function splitDetail(name: string): [string, string] {
  const match = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(name);
  return match ? [match[1], match[2]] : [name, ''];
}

/** shields.io static badge text: `-` and `_` are doubled, the rest URL-encoded. */
function badgeText(text: string): string {
  return encodeURIComponent(text.replace(/-/g, '--').replace(/_/g, '__')).replace(/%20/g, '_');
}

export interface TechBadge {
  label: string;
  group: BadgeGroup;
  url: string;
}

function badge({ label, color, group, logo, logoColor }: TechBrand): TechBadge {
  const logoQuery = logo ? `&logo=${logo}&logoColor=${logoColor}` : '';
  return {
    label,
    group,
    url: `https://img.shields.io/badge/${badgeText(label)}-${color}?style=flat-square${logoQuery}`,
  };
}

/** The known brands of a name, alone or combined ("React & Next.js"): all of them or none. */
function namedBrands(name: string): TechBrand[] {
  const names = BRANDS[brandKey(name)] ? [name] : name.split(/[/&]/);
  const brands = names.map((part) => BRANDS[brandKey(part)]);
  return brands.every(Boolean) ? brands : [];
}

/**
 * The known brands of a skill, with the tools its parentheses name. When only
 * those are known, they count if `detailAlone` allows leaving out the rest.
 */
function knownBrands(name: string, detailAlone: boolean): TechBrand[] {
  const [main, detail] = splitDetail(name);
  const brands = namedBrands(main);
  return brands.length > 0 || detailAlone ? [...brands, ...namedBrands(detail)] : [];
}

/**
 * The badges of one skill: a combined name such as "React & Next.js" gives one
 * each, and `englishName` finds the brand of a translated one. An unknown skill
 * gets a neutral badge in `fallback`; without it, only the tools it names do.
 */
export function techBadges(
  name: string,
  fallback: BadgeGroup | null,
  englishName = name,
): TechBadge[] {
  const own = knownBrands(name, !fallback);
  const brands = own.length > 0 ? own : knownBrands(englishName, !fallback);
  if (brands.length > 0) {
    return brands.map(badge);
  }
  return fallback ? [badge({ label: name, color: NEUTRAL_COLOR, group: fallback })] : [];
}

/** A large header badge ("Portfolio | Website") for a contact link. */
export function contactBadgeUrl(
  label: string,
  message: string,
  color: string,
  logo?: string,
): string {
  const logoQuery = logo ? `&logo=${logo}&logoColor=white` : '';
  return `https://img.shields.io/badge/${badgeText(label)}-${badgeText(message)}-${color}?style=for-the-badge${logoQuery}`;
}
