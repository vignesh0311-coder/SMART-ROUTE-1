import type { SmartRouteStore } from './storeTypes.js';
import { SqliteStore } from './adapters/sqliteStore.js';
import { SupabaseStore } from './adapters/supabaseStore.js';

let storeInstance: SmartRouteStore | null = null;
let initPromise: Promise<SmartRouteStore> | null = null;

export function getActiveDbProvider(): 'sqlite' | 'supabase' {
  const hasSupabaseCreds = Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
  if (process.env.DB_PROVIDER === 'supabase' || hasSupabaseCreds) {
    return 'supabase';
  }
  return 'sqlite';
}

export async function getStore(): Promise<SmartRouteStore> {
  if (storeInstance) return storeInstance;
  if (!initPromise) {
    initPromise = (async () => {
      const provider = getActiveDbProvider();
      let instance: SmartRouteStore;
      if (provider === 'supabase') {
        const url = process.env.SUPABASE_URL?.trim();
        const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
        if (!url || !key) {
          throw new Error(
            'DB_PROVIDER=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
          );
        }
        instance = new SupabaseStore(url, key);
      } else {
        instance = new SqliteStore();
      }
      await instance.init();
      storeInstance = instance;
      return instance;
    })();
  }
  return initPromise;
}
