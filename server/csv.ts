// Brazilian Excel opens CSV with ";" as separator and "," as decimal mark.
// The BOM makes it read the file as UTF-8, so "Sítio" doesn't turn into "SÃ­tio".
const BOM = '﻿'

const cell = (v: string | number) => {
  const s = typeof v === 'number' ? String(v).replace('.', ',') : v
  return /[;"\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export function toExcelCsv(rows: Record<string, string | number>[], headers: Record<string, string>) {
  const keys = Object.keys(headers)
  const lines = [keys.map((k) => headers[k]).join(';')]
  for (const r of rows) lines.push(keys.map((k) => cell(r[k] ?? '')).join(';'))
  return BOM + lines.join('\r\n') + '\r\n'
}
