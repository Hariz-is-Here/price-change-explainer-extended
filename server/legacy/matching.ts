const LEGAL_ENDINGS = ['SDN BHD', 'BHD', 'CO LTD', 'LTD', 'LIMITED', 'GMBH', 'INC', 'JSC', 'CORP',
  'CORPORATION', 'PTE', 'PLC', 'LLC']
const CLOSE_SPELLING = 0.85

export function normaliseName(name: string): string {
  let text = name.toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).join(' ')
  let stripped = true
  while (stripped) {
    stripped = false
    for (const ending of LEGAL_ENDINGS) {
      if (text.endsWith(' ' + ending)) {
        text = text.slice(0, -ending.length).trim()
        stripped = true
      }
    }
  }
  return text
}

export interface SupplierMatch {
  vendor: string | null
  method: 'same name' | 'short name' | 'close spelling' | 'no match'
  score: number
}

function longestMatch(a: string, b: string, aLo: number, aHi: number, bLo: number, bHi: number): [number, number, number] {
  let best: [number, number, number] = [aLo, bLo, 0]
  for (let i = aLo; i < aHi; i++) {
    for (let j = bLo; j < bHi; j++) {
      let k = 0
      while (i + k < aHi && j + k < bHi && a[i + k] === b[j + k]) k++
      if (k > best[2]) best = [i, j, k]
    }
  }
  return best
}

function matchingCharacters(a: string, b: string, aLo = 0, aHi = a.length, bLo = 0, bHi = b.length): number {
  const [i, j, k] = longestMatch(a, b, aLo, aHi, bLo, bHi)
  if (k === 0) return 0
  return k + matchingCharacters(a, b, aLo, i, bLo, j) + matchingCharacters(a, b, i + k, aHi, j + k, bHi)
}

export function similarity(a: string, b: string): number {
  if (!a.length && !b.length) return 1
  return (2 * matchingCharacters(a, b)) / (a.length + b.length)
}

export class SupplierMatcher {
  private readonly names: Map<string, string>
  private readonly cache = new Map<string, SupplierMatch>()

  constructor(vendorNames: Map<string, string>) {
    this.names = new Map([...vendorNames].map(([vendor, name]) => [vendor, normaliseName(name)]))
  }

  match(raw: string): SupplierMatch {
    const key = normaliseName(raw)
    if (!this.cache.has(key)) this.cache.set(key, this.find(key))
    return this.cache.get(key)!
  }

  private find(key: string): SupplierMatch {
    if (!key) return { vendor: null, method: 'no match', score: 0 }
    const same = [...this.names].filter(([, name]) => name === key)
    if (same.length === 1) return { vendor: same[0]![0], method: 'same name', score: 1 }
    const short = [...this.names].filter(([, name]) => name.startsWith(key + ' '))
    if (short.length === 1) return { vendor: short[0]![0], method: 'short name', score: 1 }

    const words = key.split(' ').length
    const scores = [...this.names].map(([vendor, name]) => {
      const firstWords = name.split(' ').slice(0, words).join(' ')
      return { score: Math.max(similarity(key, name), similarity(key, firstWords)), vendor }
    }).sort((a, b) => b.score - a.score || b.vendor.localeCompare(a.vendor))
    const best = scores[0]!
    const runnerUp = scores[1]?.score ?? 0
    if (best.score >= CLOSE_SPELLING && best.score - runnerUp >= 0.05) {
      return { vendor: best.vendor, method: 'close spelling', score: Math.round(best.score * 1000) / 1000 }
    }
    return { vendor: null, method: 'no match', score: Math.round(best.score * 1000) / 1000 }
  }
}
