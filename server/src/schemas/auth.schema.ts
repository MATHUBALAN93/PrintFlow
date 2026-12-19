import { z } from 'zod';

export const adminLoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(150),
  password: z.string().min(6, 'Password is required').max(128),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
