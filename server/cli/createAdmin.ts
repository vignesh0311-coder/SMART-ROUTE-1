import 'dotenv/config';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { getStore } from '../store.js';
import { hashPassword, recordAuditLog } from '../security.js';

async function main() {
  const store = await getStore();
  const cnt = await store.countSuperAdmins();

  if (cnt > 0) {
    console.log('Super Admin already exists. Aborting.');
    process.exit(0);
  }

  const rl = readline.createInterface({ input, output });
  try {
    const name = (await rl.question('Super Admin Full Name: ')).trim();
    const email = (await rl.question('Super Admin Email: ')).trim().toLowerCase();
    const phone = (await rl.question('Phone Number (optional): ')).trim();
    const password = await rl.question('Password (min 8 chars): ');

    if (name.length < 2 || !email.includes('@') || password.length < 8) {
      console.error('Invalid name, email, or password (min 8 chars).');
      process.exit(1);
    }

    const id = crypto.randomUUID();
    await store.createUser({
      id,
      email,
      passwordHash: hashPassword(password),
      name,
      role: 'super_admin',
      phone: phone || null,
      createdAt: new Date().toISOString(),
    });

    await recordAuditLog({
      actorUserId: id,
      actorEmail: email,
      actorRole: 'super_admin',
      action: 'INITIAL_SUPER_ADMIN_CREATED_CLI',
      targetType: 'user',
      targetId: id,
      details: 'First Super Admin created via CLI tool.',
    });

    console.log(`Created Super Admin: ${email}`);
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
