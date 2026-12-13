import prefixCsvText from '../PREFIXOS.csv?raw'

export type PrefixEntry = {
  company: string
  prefix: string
}

function parsePrefixCsv(csv: string): PrefixEntry[] {
  function parseRow(row: string): string[] {
    const values: string[] = []
    let value = ''
    let quoted = false
    for (let index = 0; index < row.length; index += 1) {
      const character = row[index]
      if (character === '"' && quoted && row[index + 1] === '"') {
        value += '"'
        index += 1
      } else if (character === '"') {
        quoted = !quoted
      } else if (character === ',' && !quoted) {
        values.push(value)
        value = ''
      } else {
        value += character
      }
    }
    if (quoted) throw new Error('O arquivo PREFIXOS.csv contém uma linha com aspas sem fechamento.')
    values.push(value)
    return values
  }

  const rows = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((row) => row.trim())
  if (parseRow(rows[0] ?? '').map((value) => value.trim().toLocaleLowerCase('pt-BR')).join(',') !== 'empresa,prefixo') {
    throw new Error('O cabeçalho do PREFIXOS.csv deve conter as colunas empresa,prefixo.')
  }

  const seen = new Set<string>()
  return rows.slice(1).map((row, index) => {
    const [company = '', prefix = '', ...extra] = parseRow(row).map((value) => value.trim())
    if (extra.length > 0 || !company || !/^\d{1,20}$/.test(prefix)) {
      throw new Error(`A linha ${index + 2} do PREFIXOS.csv precisa ter uma empresa e um prefixo numérico.`)
    }
    const key = `${company}\u0000${prefix}`
    if (seen.has(key)) return null
    seen.add(key)
    return { company, prefix }
  }).filter((entry): entry is PrefixEntry => entry !== null)
}

const prefixCompanyOrder = [
  'PRAIA SOL',
  'VEREDA',
  'SERRAMAR',
  'SERRANA',
  'SANTA PAULA',
  'SANTA ZITA',
  'NOVA TRANSPORTES',
  'UNIMAR',
  'SATÉLITE',
]

export const prefixEntries = parsePrefixCsv(prefixCsvText)
export const prefixCompanies = [...new Set(prefixEntries.map((entry) => entry.company))].sort((left, right) => {
  const leftOrder = prefixCompanyOrder.indexOf(left)
  const rightOrder = prefixCompanyOrder.indexOf(right)
  if (leftOrder !== -1 || rightOrder !== -1) {
    if (leftOrder === -1) return 1
    if (rightOrder === -1) return -1
    return leftOrder - rightOrder
  }
  return left.localeCompare(right, 'pt-BR')
})
