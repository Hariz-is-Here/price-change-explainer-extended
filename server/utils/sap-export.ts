function sapNumber(value: string): string {
  return value.replace('.', ',')
}

function sapDate(iso: string): string {
  const [year, month, day] = iso.split('-')
  return `${day}.${month}.${year}`
}

function cell(value: string): string {
  const text = value.replace(/[\r\n;]+/g, ' ').trim()
  return /^[=+\-@\t]/.test(text) ? `'${text}` : text
}

export function sapExportCsv(rows: Record<string, string | number | null>[]): string {
  const header = ['Vendor', 'Material', 'Net price', 'Crcy', 'Per', 'Valid from', 'Submission', 'Approved by', 'Approved on', 'Reason']
  const lines = [header.join(';')]
  for (const r of rows) {
    lines.push([
      String(r.vendor_id).padStart(10, '0'),
      String(r.material).padStart(18, '0'),
      sapNumber(String(r.price)),
      String(r.currency),
      String(r.per),
      sapDate(String(r.effective_date)),
      String(r.id),
      cell(String(r.decided_by_name ?? '')),
      r.decided_at ? sapDate(String(r.decided_at).slice(0, 10)) : '',
      cell(String(r.reason)),
    ].join(';'))
  }
  return lines.join('\r\n') + '\r\n'
}
