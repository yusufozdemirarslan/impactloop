// Minimal RFC 4180 CSV reading and writing (no dependency).

export type CsvRow = Record<string, string>

function quote(v: string) {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export function toCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const lines = [columns.join(',')]
  for (const r of rows) {
    lines.push(
      columns
        .map((c) => {
          const v = r[c]
          if (v === null || v === undefined) return ''
          if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
          return quote(String(v))
        })
        .join(','),
    )
  }
  return lines.join('\n') + '\n'
}

export function parseCsv(text: string): { columns: string[]; rows: CsvRow[] } {
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ',') {
      record.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      record.push(field)
      field = ''
      if (record.length > 1 || record[0] !== '') records.push(record)
      record = []
    } else field += ch
  }
  if (field !== '' || record.length) {
    record.push(field)
    records.push(record)
  }
  const [columns = [], ...body] = records
  return { columns, rows: body.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? '']))) }
}
