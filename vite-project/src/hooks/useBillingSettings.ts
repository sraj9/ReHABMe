import { useSingletonRow } from './useSingletonRow'
import type { BillingSettings } from '../lib/types'

const DEFAULTS: BillingSettings = {
  id: 1,
  default_session_fee: 0,
  upi_id: '',
  upi_payee_name: '',
  updated_at: new Date().toISOString(),
}

/**
 * The single billing_settings row: default session fee and the clinic UPI ID.
 * Readable by all staff, editable by admins.
 */
export function useBillingSettings() {
  const { row, loading, error, save } = useSingletonRow('billing_settings', 'rehabme_billing_settings_v1', DEFAULTS)
  return { billing: row, loading, error, save }
}
