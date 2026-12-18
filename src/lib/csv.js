/** Gera e baixa um CSV (separador ";" e BOM para abrir certo no Excel). */
export function baixarCsv(nomeArquivo, linhas) {
  const csv = linhas
    .map((linha) => linha.map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(';'))
    .join('\n')
  const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivo
  a.click()
  URL.revokeObjectURL(url)
}

/** Número com vírgula decimal para o Excel em português. */
export const csvNum = (v) => Number(v || 0).toFixed(2).replace('.', ',')
