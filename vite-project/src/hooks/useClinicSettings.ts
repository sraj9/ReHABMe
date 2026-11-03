import { useSingletonRow } from './useSingletonRow'
import type { ClinicSettings } from '../lib/types'

const DEFAULTS: ClinicSettings = {
  id: 1,
  clinic_name: 'ReHABMe Rehabilitation and Physiotherapy Center',
  clinic_phone: '',
  clinic_email: '',
  clinic_address: '',
  business_hours: '',
  tax_id: '',
  whatsapp_phone_number_id: '',
  whatsapp_access_token: '',
  whatsapp_template_invite: 'staff_invite',
  whatsapp_template_reminder: 'appointment_reminder',
  whatsapp_template_receipt: 'payment_receipt',
  whatsapp_template_session: 'session_update',
  whatsapp_reminders_since: null,
  whatsapp_receipts_since: null,
  whatsapp_sessions_since: null,
  updated_at: new Date().toISOString(),
}

/**
 * The single clinic_settings row (clinic info + WhatsApp API config).
 * Admin-only by RLS in live mode; localStorage-backed in demo mode.
 */
export function useClinicSettings() {
  const { row, loading, error, save } = useSingletonRow('clinic_settings', 'rehabme_clinic_settings_v1', DEFAULTS)
  return { settings: row, loading, error, save }
}
