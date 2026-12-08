export interface UserRow {
  id: number
  email: string
  name: string
  role: string
  vendor_id: string | null
  vendor_name: string | null
  active: number
  demo: number
  locked_until: string | null
  failed_logins: number
  created_at: string
}

export interface VendorRow {
  vendor_id: string
  name: string
  in_sap: number
}

export interface ImportRunRow {
  id: number
  started_at: string
  finished_at: string | null
  status: string
  summary: string | null
}

export interface ImportIssueRow {
  severity: string
  code: string
  message: string
  source_file: string | null
  source_row: number | null
}

export interface AuditRow {
  id: number
  at: string
  user_id: number | null
  user_email: string | null
  action: string
  entity: string | null
  entity_id: string | null
  old_value: string | null
  new_value: string | null
  reason: string | null
  request_id: string | null
}

export interface OutboxRow {
  id: number
  at: string
  subject: string
  body: string
}

export interface SubmissionRow {
  id: number
  vendor_id: string
  material: string
  description: string | null
  price: string
  currency: string
  per: number
  effective_date: string
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  previous_price: string | null
  previous_currency: string | null
  previous_per: string | null
  change_pct: string | null
  flags: string
  submitted_at: string
  decided_at: string | null
  decision_note: string | null
  exported_at: string | null
  vendor_name: string | null
  in_sap: number | null
  submitted_by_name: string | null
  decided_by_name: string | null
}
