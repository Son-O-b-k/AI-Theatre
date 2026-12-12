import { useEffect, useState } from 'react'
import { api } from '../api'

/** Where people write for help, as the admins set it; empty until known, or when none is set. */
export function useSupportEmail(): string {
  const [email, setEmail] = useState('')
  useEffect(() => {
    api.supportEmail().then(setEmail)
  }, [])
  return email
}
