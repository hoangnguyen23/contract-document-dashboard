export interface User {
  id: string;
  username: string;
  displayName: string;
  permissions: ('SENSITIVE_READ' | 'EXPORT')[];
  active: boolean;
  branchIds: string[];
  roles: string[];
  createdAt: string;
}

export interface SessionData {
  authenticated: boolean;
  csrfToken: string;
  user: User | null;
  expiresAt: string | null;
}

export interface ApiProblem {
  code: string;
  message: string;
  status?: number;
  details?: Record<string, unknown>;
}
