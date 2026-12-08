import { describe, expect, it } from 'vitest'
import { createUserSchema, decisionSchema, loginSchema, passwordSchema, submissionSchema } from '../shared/validation'

const good = { material: '100005', price: '12.50', currency: 'MYR', per: '1', effectiveDate: '2027-01-01', reason: 'Resin price went up 8% in November' }

describe('form checks shared by the pages and the server', () => {
  it('accepts a normal price submission', () => {
    const result = submissionSchema.safeParse(good)
    expect(result.success).toBe(true)
    expect(result.data?.per).toBe(1)
  })

  it.each(['0', '-1', 'abc', '1e5', '1.1234567', '12,50', ''])('refuses the price "%s"', (price) => {
    expect(submissionSchema.safeParse({ ...good, price }).success).toBe(false)
  })

  it('refuses other currencies, price units, bad dates and short reasons', () => {
    expect(submissionSchema.safeParse({ ...good, currency: 'GBP' }).success).toBe(false)
    expect(submissionSchema.safeParse({ ...good, per: 10 }).success).toBe(false)
    expect(submissionSchema.safeParse({ ...good, effectiveDate: '2027-02-30x' }).success).toBe(false)
    expect(submissionSchema.safeParse({ ...good, effectiveDate: '01/01/2027' }).success).toBe(false)
    expect(submissionSchema.safeParse({ ...good, reason: 'up' }).success).toBe(false)
    expect(submissionSchema.safeParse({ ...good, material: "100005' or 1=1" }).success).toBe(false)
  })

  it('asks for a real password', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false)
    expect(passwordSchema.safeParse('onlylettershere').success).toBe(false)
    expect(passwordSchema.safeParse('Good password 2027').success).toBe(true)
  })

  it('needs a note to reject, and a supplier for a supplier account', () => {
    expect(decisionSchema.safeParse({ decision: 'reject', note: '' }).success).toBe(false)
    expect(decisionSchema.safeParse({ decision: 'approve' }).success).toBe(true)
    expect(createUserSchema.safeParse({ name: 'Ali', email: 'ali@test.my', role: 'supplier', password: 'Good password 2027' }).success).toBe(false)
  })

  it('cleans up the email at sign-in', () => {
    expect(loginSchema.parse({ email: '  Buyer@Test.MY ', password: 'x' }).email).toBe('buyer@test.my')
  })
})
