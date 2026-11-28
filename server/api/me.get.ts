import { defineEventHandler } from 'h3'
import type { AuthUser } from '../utils/cloudflare'

export default defineEventHandler((event) => {
  const user = event.context.authUser as AuthUser
  return {
    authenticated: true,
    email: user.email,
  }
})
