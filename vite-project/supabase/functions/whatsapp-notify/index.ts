// whatsapp-notify edge function
// WhatsApp messages to patients, sent from the clinic's Cloud API number:
//   run   — called every 5 minutes by pg_cron (x-cron-secret header). Sends
//           appointment reminders, payment receipts and session updates that
//           are due and not yet sent.
//   test  — admin-only: send one template with sample values to a number.
//
// Each feature is switched on in Settings → WhatsApp; the switch stores the
// time it was turned on, and only things recorded after that get a message.
// Every send/skip is logged in whatsapp_messages (one row per kind + ref_id),
// which is also what stops a message going out twice.
//
// Deploy with --no-verify-jwt: the cron call carries no user JWT.

import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
)

// Clinic runs on Indian time; reminders respect quiet hours there
const IST_OFFSET_MS = 330 * 60_000
const QUIET_BEFORE_HOUR = 8
const QUIET_FROM_HOUR = 21
// Leave the 1-minute session undo window (and quick payment fixes) time to happen
const SETTLE_MS = 2 * 60_000
// Never reach further back than this, whatever the switch time says
const LOOKBACK_MS = 2 * 24 * 60 * 60_000
const BATCH = 50

type Kind = 'reminder' | 'receipt' | 'session'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

/** Digits only, as the Cloud API "to" field expects (E.164 without '+'). */
function waNumber(phone: string): string {
  return phone.replace(/[^\d]/g, '')
}

/** Country code optional — bare 10-digit numbers are assumed Indian (+91). */
function normalizePhone(input: string | null | undefined): string | null {
  const compact = (input ?? '').replace(/[\s()-]/g, '')
  if (/^\+\d{8,15}$/.test(compact)) return compact
  if (/^\d{10}$/.test(compact)) return `+91${compact}`
  if (/^\d{11,15}$/.test(compact)) return `+${compact}`
  return null
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

/** "Tue, 14 Oct 2026" for a YYYY-MM-DD date or an ISO timestamp, in IST. */
function istDate(value: string): string {
  const date = value.length === 10 ? new Date(`${value}T00:00:00+05:30`) : new Date(value)
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  })
}

/** "10:30 AM" from a Postgres time "10:30:00". */
function clockTime(time: string): string {
  const [h, m] = time.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

const appointmentTypeLabels: Record<string, string> = {
  initial_assessment: 'initial assessment',
  follow_up: 'follow-up',
  physiotherapy: 'physiotherapy',
  occupational_therapy: 'occupational therapy',
  speech_therapy: 'speech therapy',
  hydrotherapy: 'hydrotherapy',
}

const methodLabels: Record<string, string> = {
  cash: 'cash', upi: 'UPI', card: 'card', bank_transfer: 'bank transfer', other: 'other',
}

interface Settings {
  whatsapp_phone_number_id: string | null
  whatsapp_access_token: string | null
  whatsapp_template_reminder: string
  whatsapp_template_receipt: string
  whatsapp_template_session: string
  whatsapp_reminders_since: string | null
  whatsapp_receipts_since: string | null
  whatsapp_sessions_since: string | null
}

async function getSettings(): Promise<Settings | null> {
  const { data } = await admin.from('clinic_settings').select('*').eq('id', 1).single()
  return (data as Settings | null) ?? null
}

async function sendTemplate(
  settings: Settings,
  template: string,
  to: string,
  params: string[]
): Promise<{ sent: boolean; error?: string }> {
  const res = await fetch(
    `https://graph.facebook.com/v21.0/${settings.whatsapp_phone_number_id}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.whatsapp_access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: waNumber(to),
        type: 'template',
        template: {
          name: template,
          language: { code: 'en' },
          components: [
            {
              type: 'body',
              // Template parameters may not contain newlines or tabs
              parameters: params.map(text => ({ type: 'text', text: text.replace(/\s+/g, ' ').trim() || '-' })),
            },
          ],
        },
      }),
    }
  )
  if (!res.ok) {
    const detail = await res.text()
    return { sent: false, error: `WhatsApp API ${res.status}: ${detail.slice(0, 300)}` }
  }
  return { sent: true }
}

/** ids of this kind that already have a log row (sent, failed or skipped). */
async function alreadyLogged(kind: Kind, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const { data } = await admin.from('whatsapp_messages').select('ref_id').eq('kind', kind).in('ref_id', ids)
  return new Set((data ?? []).map(r => r.ref_id as string))
}

interface Outgoing {
  refId: string
  patientId: string
  patient: { full_name: string; phone: string | null; is_active?: boolean } | null
  params: (name: string) => string[]
}

/**
 * Claim each message with a log row first (the unique index makes a
 * concurrent run skip it), then send and record the outcome.
 */
async function deliver(settings: Settings, kind: Kind, template: string, items: Outgoing[]) {
  let sent = 0
  for (const item of items) {
    const phone = normalizePhone(item.patient?.phone)
    const skipReason = !item.patient
      ? 'Patient not found'
      : !phone
        ? 'Patient has no valid mobile number'
        : null
    const { data: claim, error: claimError } = await admin
      .from('whatsapp_messages')
      .insert({
        kind,
        ref_id: item.refId,
        patient_id: item.patientId,
        to_phone: phone,
        status: skipReason ? 'skipped' : 'failed',
        error: skipReason ?? 'Sending…',
      })
      .select('id')
      .single()
    if (claimError || !claim || skipReason || !phone) continue

    const result = await sendTemplate(settings, template, phone, item.params(item.patient!.full_name))
    await admin
      .from('whatsapp_messages')
      .update({ status: result.sent ? 'sent' : 'failed', error: result.error ?? null })
      .eq('id', claim.id)
    if (result.sent) sent++
  }
  return sent
}

/**
 * The patient's running account balance (+ advance, − due):
 * opening balance + payments − issued invoices − walk-in session fees.
 */
async function accountBalance(patientId: string): Promise<number> {
  const [patient, payments, invoices, sessions] = await Promise.all([
    admin.from('patients').select('opening_balance').eq('id', patientId).single(),
    admin.from('payments').select('amount').eq('patient_id', patientId).eq('voided', false),
    admin.from('invoices').select('total_amount').eq('patient_id', patientId).neq('status', 'draft'),
    admin.from('patient_sessions').select('fee').eq('patient_id', patientId).gt('fee', 0),
  ])
  const sum = (rows: Record<string, unknown>[] | null, key: string) =>
    (rows ?? []).reduce((total, row) => total + Number(row[key] ?? 0), 0)
  const balance = Number(patient.data?.opening_balance ?? 0)
    + sum(payments.data, 'amount')
    - sum(invoices.data, 'total_amount')
    - sum(sessions.data, 'fee')
  return Math.round(balance * 100) / 100
}

function balanceText(balance: number): string {
  if (balance < 0) return `balance due ${rupees(-balance)}`
  if (balance > 0) return `advance balance ${rupees(balance)}`
  return 'account fully settled'
}

function windowStart(since: string): string {
  return new Date(Math.max(Date.parse(since), Date.now() - LOOKBACK_MS)).toISOString()
}

// ------------------------------------------------------------
// Appointment reminders: scheduled appointments starting 1–24h
// from now, sent outside quiet hours
// ------------------------------------------------------------
async function runReminders(settings: Settings): Promise<number> {
  const now = Date.now()
  const istHour = new Date(now + IST_OFFSET_MS).getUTCHours()
  if (istHour < QUIET_BEFORE_HOUR || istHour >= QUIET_FROM_HOUR) return 0

  const istToday = new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10)
  const istDayAfter = new Date(now + IST_OFFSET_MS + 2 * 86_400_000).toISOString().slice(0, 10)
  const { data } = await admin
    .from('appointments')
    .select('id, patient_id, appointment_date, appointment_time, type, patient:patients(full_name, phone, is_active)')
    .eq('status', 'scheduled')
    .gte('appointment_date', istToday)
    .lte('appointment_date', istDayAfter)
    .limit(500)

  const due = (data ?? []).filter(a => {
    const startsAt = Date.parse(`${a.appointment_date}T${a.appointment_time}+05:30`)
    return startsAt - now >= 60 * 60_000 && startsAt - now <= 24 * 60 * 60_000
  })
  const done = await alreadyLogged('reminder', due.map(a => a.id))

  const items: Outgoing[] = due
    .filter(a => !done.has(a.id))
    .slice(0, BATCH)
    .map(a => ({
      refId: a.id,
      patientId: a.patient_id,
      patient: a.patient as unknown as Outgoing['patient'],
      params: name => [
        name,
        appointmentTypeLabels[a.type] ?? 'physiotherapy',
        istDate(a.appointment_date),
        clockTime(a.appointment_time),
      ],
    }))
  return deliver(settings, 'reminder', settings.whatsapp_template_reminder, items)
}

// ------------------------------------------------------------
// Payment receipts
// ------------------------------------------------------------
async function runReceipts(settings: Settings): Promise<number> {
  const { data } = await admin
    .from('payments')
    .select('id, patient_id, invoice_id, amount, method, paid_at, patient:patients(full_name, phone), invoice:invoices(invoice_number)')
    .eq('voided', false)
    .gte('created_at', windowStart(settings.whatsapp_receipts_since!))
    .lte('created_at', new Date(Date.now() - SETTLE_MS).toISOString())
    .order('created_at')
    .limit(200)

  const done = await alreadyLogged('receipt', (data ?? []).map(p => p.id))
  const pending = (data ?? []).filter(p => !done.has(p.id)).slice(0, BATCH)

  const items: Outgoing[] = []
  for (const p of pending) {
    const invoice = p.invoice as unknown as { invoice_number: string } | null
    const balance = await accountBalance(p.patient_id)
    const detail = invoice
      ? `Towards invoice ${invoice.invoice_number}, ${balanceText(balance)}`
      : `Added to your account, ${balanceText(balance)}`
    items.push({
      refId: p.id,
      patientId: p.patient_id,
      patient: p.patient as unknown as Outgoing['patient'],
      params: name => [name, rupees(Number(p.amount)), methodLabels[p.method] ?? p.method, istDate(p.paid_at), detail],
    })
  }
  return deliver(settings, 'receipt', settings.whatsapp_template_receipt, items)
}

// ------------------------------------------------------------
// Session / package updates
// ------------------------------------------------------------
async function runSessions(settings: Settings): Promise<number> {
  const { data } = await admin
    .from('patient_sessions')
    .select('id, patient_id, package_id, session_at, fee, patient:patients(full_name, phone), package:packages(name, total_sessions)')
    .gte('created_at', windowStart(settings.whatsapp_sessions_since!))
    .lte('created_at', new Date(Date.now() - SETTLE_MS).toISOString())
    .order('created_at')
    .limit(200)

  const done = await alreadyLogged('session', (data ?? []).map(s => s.id))
  const pending = (data ?? []).filter(s => !done.has(s.id)).slice(0, BATCH)

  const packageIds = [...new Set(pending.map(s => s.package_id).filter(Boolean))] as string[]
  const usedByPackage = new Map<string, number>()
  if (packageIds.length > 0) {
    const { data: packageSessions } = await admin
      .from('patient_sessions')
      .select('package_id')
      .in('package_id', packageIds)
    for (const s of packageSessions ?? []) {
      usedByPackage.set(s.package_id, (usedByPackage.get(s.package_id) ?? 0) + 1)
    }
  }

  const items: Outgoing[] = []
  for (const s of pending) {
    const pkg = s.package as unknown as { name: string; total_sessions: number } | null
    let detail = 'Walk-in visit'
    if (pkg && s.package_id) {
      const used = usedByPackage.get(s.package_id) ?? 0
      const remaining = Math.max(0, pkg.total_sessions - used)
      detail = `${pkg.name}: ${used} of ${pkg.total_sessions} sessions used, ${remaining} remaining`
    } else if (Number(s.fee) > 0) {
      detail = `Walk-in visit fee ${rupees(Number(s.fee))}, ${balanceText(await accountBalance(s.patient_id))}`
    }
    items.push({
      refId: s.id,
      patientId: s.patient_id,
      patient: s.patient as unknown as Outgoing['patient'],
      params: name => [name, istDate(s.session_at), detail],
    })
  }
  return deliver(settings, 'session', settings.whatsapp_template_session, items)
}

// Sample values for the admin test send, one set per template
function sampleParams(kind: Kind): string[] {
  const today = istDate(new Date().toISOString())
  if (kind === 'reminder') return ['Test Patient', 'physiotherapy', today, '10:30 AM']
  if (kind === 'receipt') return ['Test Patient', rupees(1500), 'UPI', today, `Added to your account, ${balanceText(900)}`]
  return ['Test Patient', today, 'Knee Rehab: 3 of 10 sessions used, 7 remaining']
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json(400, { error: 'Invalid JSON body' })
  }

  const settings = await getSettings()
  const configured = !!settings?.whatsapp_phone_number_id && !!settings?.whatsapp_access_token

  // ----------------------------------------------------------
  // RUN (cron)
  // ----------------------------------------------------------
  if (body.action === 'run') {
    const { data: secret } = await admin
      .from('app_secrets')
      .select('value')
      .eq('name', 'whatsapp_cron_secret')
      .single()
    if (!secret?.value || req.headers.get('x-cron-secret') !== secret.value) {
      return json(401, { error: 'Not authorised' })
    }
    if (!settings || !configured) return json(200, { ok: true, skipped: 'WhatsApp not configured' })

    const result = {
      reminders: settings.whatsapp_reminders_since ? await runReminders(settings) : 0,
      receipts: settings.whatsapp_receipts_since ? await runReceipts(settings) : 0,
      sessions: settings.whatsapp_sessions_since ? await runSessions(settings) : 0,
    }
    return json(200, { ok: true, ...result })
  }

  // ----------------------------------------------------------
  // TEST (admin)
  // ----------------------------------------------------------
  if (body.action === 'test') {
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: userData } = await admin.auth.getUser(jwt)
    if (!userData?.user) return json(401, { error: 'Not authenticated' })
    const { data: callerProfile } = await admin
      .from('profiles')
      .select('role')
      .eq('user_id', userData.user.id)
      .single()
    if (callerProfile?.role !== 'admin') return json(403, { error: 'Admin access required' })

    const kind = body.kind as Kind
    if (!['reminder', 'receipt', 'session'].includes(kind)) return json(400, { error: 'Unknown message type' })
    const to = normalizePhone(String(body.to ?? ''))
    if (!to) return json(400, { error: 'Enter a valid mobile number, e.g. 9876543210 or +919876543210' })
    if (!settings || !configured) {
      return json(400, { error: 'WhatsApp is not configured — save the number ID and token first' })
    }

    const template = {
      reminder: settings.whatsapp_template_reminder,
      receipt: settings.whatsapp_template_receipt,
      session: settings.whatsapp_template_session,
    }[kind]
    const result = await sendTemplate(settings, template, to, sampleParams(kind))
    await admin.from('whatsapp_messages').insert({
      kind: 'test',
      to_phone: to,
      status: result.sent ? 'sent' : 'failed',
      error: result.error ?? `${kind} template test`,
    })
    return json(result.sent ? 200 : 400, {
      ok: result.sent,
      whatsapp_sent: result.sent,
      whatsapp_error: result.error,
    })
  }

  return json(400, { error: `Unknown action: ${String(body.action)}` })
})
