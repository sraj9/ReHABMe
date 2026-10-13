import { supabase, isSupabaseConfigured } from './supabase'
import type { StaffProfile } from './types'

export interface StaffAdminResult {
  ok: boolean
  error?: string
  profile?: StaffProfile
  temp_password?: string
  whatsapp_sent?: boolean
  whatsapp_error?: string
}

/**
 * Calls the staff-admin edge function (invite / reset_password / test_whatsapp).
 * Only available in live mode — demo mode handles staff changes locally.
 */
export function staffAdmin(body: Record<string, unknown>): Promise<StaffAdminResult> {
  return invokeAsStaff('staff-admin', body)
}

/** Calls the whatsapp-notify edge function (test sends of the patient templates). */
export function whatsappNotify(body: Record<string, unknown>): Promise<StaffAdminResult> {
  return invokeAsStaff('whatsapp-notify', body)
}

async function invokeAsStaff(fn: string, body: Record<string, unknown>): Promise<StaffAdminResult> {
  if (!isSupabaseConfigured) {
    return { ok: false, error: 'Connect Supabase to use this feature' }
  }

  // A silently-expired login (app left open, phone in background) would reach
  // the server with a dead token and fail as "Not authenticated" — refresh
  // first and send the fresh token explicitly.
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) {
    void supabase.auth.signOut()
    return { ok: false, error: 'Your session has expired — please sign in again' }
  }

  const { data, error } = await supabase.functions.invoke(fn, {
    body,
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  if (error) {
    // Non-2xx responses carry the server's message in the response body
    const context = (error as { context?: Response }).context
    if (context) {
      try {
        const detail = (await context.json()) as { error?: string }
        if (detail.error) return { ok: false, error: detail.error }
      } catch {
        // fall through to the generic message
      }
    }
    return { ok: false, error: error.message }
  }
  return data as StaffAdminResult
}
