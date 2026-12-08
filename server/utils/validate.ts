import { createError, getQuery, readBody, type H3Event } from 'h3'
import type { ZodType } from 'zod'
import { fieldErrors, firstError } from '../../shared/validation'

export function validate<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw createError({ statusCode: 400, statusMessage: firstError(result.error), data: { fields: fieldErrors(result.error) } })
  }
  return result.data
}

export async function readValidBody<T>(event: H3Event, schema: ZodType<T>): Promise<T> {
  return validate(schema, await readBody(event).catch(() => null))
}

export function readValidQuery<T>(event: H3Event, schema: ZodType<T>): T {
  return validate(schema, getQuery(event))
}

export function idParam(value: string | undefined): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw createError({ statusCode: 400, statusMessage: 'Not a valid id' })
  return id
}
