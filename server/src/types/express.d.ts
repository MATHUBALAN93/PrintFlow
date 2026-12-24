import type { AdminRole } from '@prisma/client';

export interface AuthenticatedAdmin {
  adminUserId: string;
  sessionId: string;
  shopId: string;
  email: string;
  name: string;
  role: AdminRole;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthenticatedAdmin;
      rawBody?: Buffer;
    }
  }
}
