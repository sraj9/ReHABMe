import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { Users, CalendarDays, Receipt, TrendingUp, Clock, CheckCircle, AlertCircle, Activity, IndianRupee, Play } from 'lucide-react'
import StatCard from '../components/ui/StatCard'
import Card, { CardHeader } from '../components/ui/Card'
import Badge, { getAppointmentStatusBadge } from '../components/ui/Badge'
import RecordPaymentModal from '../components/RecordPaymentModal'
import InvoicePickerModal from '../components/InvoicePickerModal'
import ReceivePaymentModal from '../components/ReceivePaymentModal'
import StartSessionModal from '../components/StartSessionModal'
import { formatCurrency } from '../lib/format'
import { deriveRecentActivity } from '../lib/activity'
import { useAuth } from '../hooks/useAuth'
import { usePatientsContext } from '../context/PatientsContext'
import { useAppointmentsContext } from '../context/AppointmentsContext'
import { useNotesContext } from '../context/NotesContext'
import { useInvoicesContext } from '../context/InvoicesContext'
import { usePaymentsContext } from '../context/PaymentsContext'
import { useSessionsContext } from '../context/SessionsContext'
import { effectivePayments, accountBalances, accountTotals } from '../lib/ledger'
import type { Invoice } from '../lib/types'

export default function Dashboard() {
  const navigate = useNavigate()
  const today = format(new Date(), 'yyyy-MM-dd')
  const [showPicker, setShowPicker] = useState(false)
  const [showReceivePayment, setShowReceivePayment] = useState(false)
  const [paymentTarget, setPaymentTarget] = useState<Invoice | null>(null)
  const [showStartSession, setShowStartSession] = useState(false)

  const { user, profile } = useAuth()
  const { patients } = usePatientsContext()
  const { appointments } = useAppointmentsContext()
  const { notes } = useNotesContext()
  const { invoices } = useInvoicesContext()
  const { payments } = usePaymentsContext()
  const { sessions } = useSessionsContext()

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const userName = profile?.full_name || (user?.user_metadata?.full_name as string | undefined) || user?.email?.split('@')[0] || 'there'

  const todaysAppointments = appointments.filter(a => a.appointment_date === today)

  // Sessions actually logged today (distinct from scheduled appointments)
  const todayKey = new Date().toDateString()
  const todaysSessions = sessions
    .filter(s => new Date(s.session_at).toDateString() === todayKey)
    .sort((a, b) => new Date(b.session_at).getTime() - new Date(a.session_at).getTime())
  const pendingInvoices = invoices.filter(i => i.status === 'sent' || i.status === 'overdue')
  // Money actually received (payments register), not invoice statuses
  const totalRevenue = effectivePayments(payments).reduce((sum, p) => sum + p.amount, 0)
  // What patients owe, from their running account balances
  const dues = accountTotals(accountBalances(patients, invoices, payments, sessions))
  const recentActivity = deriveRecentActivity(patients, appointments, notes, invoices)

  const appointmentTypeLabels: Record<string, string> = {
    initial_assessment: 'Initial Assessment',
    follow_up: 'Follow Up',
    physiotherapy: 'Physiotherapy',
    occupational_therapy: 'OT',
    speech_therapy: 'Speech Therapy',
    hydrotherapy: 'Hydrotherapy',
  }

  const getActivityIcon = (type: string) => {
    switch (type) {
      case 'appointment': return <CalendarDays size={14} />
      case 'patient': return <Users size={14} />
      case 'invoice': return <Receipt size={14} />
      case 'note': return <Activity size={14} />
      default: return <Activity size={14} />
    }
  }

  const getActivityColor = (type: string) => {
    switch (type) {
      case 'appointment': return 'bg-blue-100 text-blue-600'
      case 'patient': return 'bg-green-100 text-green-600'
      case 'invoice': return 'bg-amber-100 text-amber-600'
      case 'note': return 'bg-purple-100 text-purple-600'
      default: return 'bg-gray-100 text-gray-600'
    }
  }

  return (
    <div className="space-y-6">
      {/* Welcome banner */}
      <div className="bg-gradient-to-r from-[#3d9cd6] to-[#1e7ab4] rounded-2xl p-5 sm:p-6 text-white">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold">{greeting}, {userName}!</h2>
            <p className="text-blue-100 text-sm mt-1">
              {format(new Date(), 'EEEE, MMMM d, yyyy')} &mdash; You have {todaysAppointments.filter(a => a.status === 'scheduled').length} appointments scheduled today
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowStartSession(true)}
              className="flex items-center gap-2 bg-[#b7f383] text-gray-800 hover:bg-[#9ee060] font-medium text-sm px-4 py-2.5 rounded-xl shadow-sm transition-colors flex-shrink-0"
            >
              <Play size={16} />
              Start Session
            </button>
            <button
              onClick={() => setShowPicker(true)}
              className="flex items-center gap-2 bg-white text-[#1e7ab4] hover:bg-blue-50 font-medium text-sm px-4 py-2.5 rounded-xl shadow-sm transition-colors flex-shrink-0"
            >
              <IndianRupee size={16} />
              Payment Received
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Total Patients"
          value={patients.length}
          subtitle={`${patients.filter(p => p.is_active).length} active`}
          icon={<Users size={24} />}
          color="primary"
        />
        <StatCard
          title="Today's Appointments"
          value={todaysAppointments.length}
          subtitle={`${todaysAppointments.filter(a => a.status === 'scheduled').length} scheduled`}
          icon={<CalendarDays size={24} />}
          color="green"
        />
        <StatCard
          title="Patient Dues"
          value={formatCurrency(dues.due)}
          subtitle={`${dues.patientsDue} patient${dues.patientsDue === 1 ? '' : 's'} owe · ${pendingInvoices.length} open invoices`}
          icon={<Receipt size={24} />}
          color="amber"
        />
        <StatCard
          title="Revenue Collected"
          value={formatCurrency(totalRevenue)}
          subtitle={`${effectivePayments(payments).length} payments received`}
          icon={<TrendingUp size={24} />}
          color="purple"
        />
      </div>

      {/* Main content grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Today's appointments */}
        <div className="xl:col-span-2">
          <Card padding="none">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Today's Schedule</h3>
                <p className="text-xs text-gray-500 mt-0.5">{format(new Date(), 'MMMM d, yyyy')}</p>
              </div>
              <button
                onClick={() => navigate('/appointments')}
                className="text-sm text-[#3d9cd6] hover:underline font-medium"
              >
                View all
              </button>
            </div>
            <div className="divide-y divide-gray-50">
              {todaysAppointments.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-gray-500">
                  No appointments scheduled for today
                </div>
              ) : (
                todaysAppointments.map(apt => (
                  <div
                    key={apt.id}
                    onClick={() => navigate('/appointments')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        if (e.key === ' ') e.preventDefault()
                        navigate('/appointments')
                      }
                    }}
                    className="px-5 py-3.5 hover:bg-gray-50 cursor-pointer transition-colors flex items-center gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3d9cd6] focus-visible:ring-inset"
                  >
                    {/* Time */}
                    <div className="flex-shrink-0 w-14 text-center">
                      <p className="text-sm font-semibold text-gray-900">{apt.appointment_time}</p>
                      <p className="text-xs text-gray-500">{apt.duration_minutes}min</p>
                    </div>

                    {/* Divider */}
                    <div className={`w-1 h-10 rounded-full flex-shrink-0 ${
                      apt.status === 'completed' ? 'bg-green-400' :
                      apt.status === 'cancelled' ? 'bg-red-400' :
                      apt.status === 'no-show' ? 'bg-amber-400' :
                      'bg-[#3d9cd6]'
                    }`} />

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900">{apt.patient?.full_name}</p>
                      <p className="text-xs text-gray-500">
                        {appointmentTypeLabels[apt.type]} &bull; {apt.therapist?.full_name} &bull; {apt.room}
                      </p>
                    </div>

                    {/* Status */}
                    <Badge variant={getAppointmentStatusBadge(apt.status)} dot>
                      {apt.status.replace('-', ' ')}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Sessions logged today */}
          <Card padding="none" className="mt-6">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Today's Sessions</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {todaysSessions.length} logged &bull; {format(new Date(), 'MMMM d, yyyy')}
                </p>
              </div>
              <button
                onClick={() => navigate('/sessions')}
                className="text-sm text-[#3d9cd6] hover:underline font-medium"
              >
                View all
              </button>
            </div>
            <div className="divide-y divide-gray-50">
              {todaysSessions.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-gray-500">
                  No sessions logged yet today
                </div>
              ) : (
                todaysSessions.slice(0, 6).map(s => (
                  <div
                    key={s.id}
                    onClick={() => navigate(`/patients/${s.patient_id}`)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        if (e.key === ' ') e.preventDefault()
                        navigate(`/patients/${s.patient_id}`)
                      }
                    }}
                    className="px-5 py-3 hover:bg-gray-50 cursor-pointer transition-colors flex items-center gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3d9cd6] focus-visible:ring-inset"
                  >
                    <div className="flex-shrink-0 w-16 text-center">
                      <p className="text-sm font-semibold text-gray-900">
                        {format(parseISO(s.session_at), 'h:mm a')}
                      </p>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{s.patient?.full_name}</p>
                      <p className="text-xs text-gray-500 truncate">
                        {s.therapist?.full_name ?? 'Therapist not specified'}
                      </p>
                    </div>
                    <Badge variant={s.package_id ? 'info' : 'warning'} size="sm">
                      {s.package_id ? (s.package?.name ?? 'Package') : 'Walk-in'}
                    </Badge>
                  </div>
                ))
              )}
              {todaysSessions.length > 6 && (
                <button
                  onClick={() => navigate('/sessions')}
                  className="w-full px-5 py-2.5 text-xs font-medium text-[#3d9cd6] hover:bg-[#3d9cd6]/5"
                >
                  + {todaysSessions.length - 6} more today
                </button>
              )}
            </div>
          </Card>
        </div>

        {/* Recent activity */}
        <div>
          <Card padding="none">
            <div className="px-5 py-4 border-b border-gray-100">
              <h3 className="text-base font-semibold text-gray-900">Recent Activity</h3>
            </div>
            <div className="p-4 space-y-3">
              {recentActivity.length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-6">No activity yet</p>
              ) : (
                recentActivity.map(activity => (
                  <div key={activity.id} className="flex items-start gap-3">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${getActivityColor(activity.type)}`}>
                      {getActivityIcon(activity.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-900 font-medium leading-relaxed">{activity.description}</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {activity.user_name ? `${activity.user_name} • ` : ''}{format(parseISO(activity.timestamp), 'MMM d, h:mm a')}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Quick stats */}
          <Card className="mt-4">
            <CardHeader title="Quick Overview" />
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-gray-600">
                  <CheckCircle size={14} className="text-green-500" />
                  Completed today
                </div>
                <span className="text-sm font-semibold">{todaysAppointments.filter(a => a.status === 'completed').length}</span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-gray-600">
                  <Clock size={14} className="text-blue-500" />
                  Remaining today
                </div>
                <span className="text-sm font-semibold">{todaysAppointments.filter(a => a.status === 'scheduled').length}</span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-gray-600">
                  <AlertCircle size={14} className="text-red-500" />
                  Overdue invoices
                </div>
                <span className="text-sm font-semibold text-red-600">{invoices.filter(i => i.status === 'overdue').length}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Pending invoices */}
      {pendingInvoices.length > 0 && (
        <Card padding="none">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-gray-900">Outstanding Invoices</h3>
              <p className="text-xs text-gray-500 mt-0.5">Invoices requiring attention</p>
            </div>
            <button onClick={() => navigate('/billing')} className="text-sm text-[#3d9cd6] hover:underline font-medium">
              View all
            </button>
          </div>
          <div className="divide-y divide-gray-50">
            {pendingInvoices.map(inv => (
              <div
                key={inv.id}
                className="px-5 py-3.5 flex items-center gap-4 hover:bg-gray-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3d9cd6] focus-visible:ring-inset"
                onClick={() => navigate('/billing')}
                role="button"
                tabIndex={0}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    if (e.key === ' ') e.preventDefault()
                    navigate('/billing')
                  }
                }}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900">{inv.invoice_number}</p>
                  <p className="text-xs text-gray-500">{inv.patient?.full_name} &bull; Due {format(parseISO(inv.due_date), 'MMM d, yyyy')}</p>
                </div>
                <p className="text-sm font-semibold text-gray-900">{formatCurrency(inv.total_amount)}</p>
                <Badge variant={inv.status === 'overdue' ? 'danger' : 'info'} dot>
                  {inv.status}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Quick payment entry */}
      {showPicker && (
        <InvoicePickerModal
          onClose={() => setShowPicker(false)}
          onSelect={invoice => { setShowPicker(false); setPaymentTarget(invoice) }}
          onAccountPayment={() => { setShowPicker(false); setShowReceivePayment(true) }}
        />
      )}
      {paymentTarget && (
        <RecordPaymentModal invoice={paymentTarget} onClose={() => setPaymentTarget(null)} />
      )}
      {showReceivePayment && (
        <ReceivePaymentModal onClose={() => setShowReceivePayment(false)} />
      )}
      {showStartSession && (
        <StartSessionModal onClose={() => setShowStartSession(false)} />
      )}
    </div>
  )
}
