import type { SupabaseClient } from '@supabase/supabase-js';

/** المزامنة السحابية اختيارية. بلا هذين المتغيرين يعمل التطبيق محليًا بالكامل. */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const cloudEnabled = !!url && !!key;

let client: Promise<SupabaseClient> | null = null;
export const cloud = () => (client ??= import('@supabase/supabase-js').then((m) => m.createClient(url!, key!)));

export interface Backup { id: string; name: string; created_at: string }
const check = <T,>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };

export const listBackups = async () => check(await (await cloud()).from('user_backups').select('id,name,created_at').order('created_at', { ascending: false }).limit(20)) as Backup[];
export const saveBackup = async (name: string, payload: unknown) => { check(await (await cloud()).from('user_backups').insert({ name, payload })); };
export const loadBackup = async (id: string) => (check(await (await cloud()).from('user_backups').select('payload').eq('id', id).single()) as { payload: unknown }).payload;
export const deleteBackup = async (id: string) => { check(await (await cloud()).from('user_backups').delete().eq('id', id)); };
