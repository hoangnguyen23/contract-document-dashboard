export type Role = 'STAFF' | 'SUPERVISOR' | 'ADMIN';

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  role: Role;
  roles: Role[];
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
  active: boolean;
  twoFactorEnabled: boolean;
}

export interface SessionData {
  authenticated: boolean;
  csrfToken: string;
  user: User | null;
  expiresAt: string | null;
  idleMinutes: number;
}
