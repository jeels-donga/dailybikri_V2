/**
 * Idempotent default admin/superAdmin seed helper (and standalone CLI).
 * Reads DEFAULT_SUPERADMIN_USERNAME / DEFAULT_SUPERADMIN_PASSWORD
 * and DEFAULT_ADMIN_USERNAME / DEFAULT_ADMIN_PASSWORD from env.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import { connectDB, disconnectDB } from '../config/db.js';
import { loadLocalEnvIfPresent } from '../config/env.js';
import * as usersRepo from '../repositories/usersRepo.js';
import { initializeTrialSubscriptionForUser } from '../services/subscriptionService.js';

const __filename = fileURLToPath(import.meta.url);

export async function ensureDefaultAdmin() {
  if (process.env.NODE_ENV === 'test') return;
  const seedSuperPassword = String(process.env.DEFAULT_SUPERADMIN_PASSWORD || '').trim();
  const seedAdminPassword = String(process.env.DEFAULT_ADMIN_PASSWORD || '').trim();

  if (seedSuperPassword.length >= 6) {
    const superAdminExists = await usersRepo.findFirstByRole('superAdmin');
    if (!superAdminExists) {
      const superUsername = String(process.env.DEFAULT_SUPERADMIN_USERNAME || 'superadmin').trim().toLowerCase();
      const existingUsername = await usersRepo.findUserByUsername(superUsername);
      if (!existingUsername) {
        await usersRepo.createUser({
          name: 'Super Admin',
          username: superUsername,
          password: seedSuperPassword,
          role: 'superAdmin',
          phone: '',
          isVerified: true,
          isActive: true
        });
        console.log(`⚡ [MySQL Auth Seeded] Super Admin: ${superUsername}`);
      }
    }
  }

  if (seedAdminPassword.length >= 6) {
    const userCount = await usersRepo.countUsers();
    if (userCount === 0) {
      const adminUsername = String(process.env.DEFAULT_ADMIN_USERNAME || 'admin').trim().toLowerCase();
      const defaultAdmin = await usersRepo.createUser({
        name: 'Store Admin',
        username: adminUsername,
        password: seedAdminPassword,
        role: 'admin',
        phone: '',
        isVerified: true,
        isActive: true
      });
      await initializeTrialSubscriptionForUser(defaultAdmin.id, {
        note: '15-day free trial initialized for default store'
      });
      console.log(`⚡ [MySQL Auth Seeded] Store Admin: ${adminUsername}`);
    }
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  loadLocalEnvIfPresent();
  connectDB()
    .then(() => ensureDefaultAdmin())
    .then(() => console.log('[mysql-seed] Done.'))
    .catch((err) => {
      console.error('[mysql-seed] Failed:', err?.message || err);
      process.exitCode = 1;
    })
    .finally(() => disconnectDB().catch(() => {}));
}
