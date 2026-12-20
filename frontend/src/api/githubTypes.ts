/** Which GitHub account the profile sync uses and whether it can publish. */
export interface GitHubStatusResponse {
  username: string;
  /** `settings`: chosen at setup; `profile`: the profile's GitHub link. */
  username_source: 'settings' | 'profile' | '';
  can_publish: boolean;
}

/** A public repository, linked to the stored project that holds it (if any). */
export interface GitHubRepository {
  name: string;
  full_name: string;
  description: string;
  html_url: string;
  homepage: string;
  language: string;
  topics: string[];
  stars: number;
  fork: boolean;
  archived: boolean;
  created_at: string;
  pushed_at: string;
  project_id: string | null;
  project_label: string;
}

export interface GitHubRepositoriesResponse {
  username: string;
  repositories: GitHubRepository[];
}

/** A repository as a Markdown file the Career Intake drafts from. */
export interface GitHubRepositoryBrief {
  filename: string;
  markdown: string;
}

/** The profile README currently on GitHub (`content` is empty when there is none). */
export interface GitHubProfileReadme {
  username: string;
  /** `<user>/<user>`, the repository whose README is the profile README. */
  repository: string;
  exists: boolean;
  content: string;
}

export interface PublishProfileReadmeResponse {
  html_url: string;
  created: boolean;
}

/** New values for a repository's public details; those left out stay as they are. */
export interface RepositoryPatch {
  name?: string;
  description?: string;
  homepage?: string;
  topics?: string[];
}

export interface UpdateRepositoryResponse {
  repository: GitHubRepository;
  /** The linked project now points at the repository's new address. */
  project_relinked: boolean;
}

/** Proposed details of one repository; empty values need no change. */
export interface RepositorySuggestion {
  name: string;
  description: string;
  homepage: string;
  topics: string[];
  /** Why each proposal is better, by field. */
  reasons: Partial<Record<'name' | 'description' | 'homepage' | 'topics', string>>;
  warnings: string[];
  has_releases: boolean;
  has_deployments: boolean;
  model_used: string;
}
