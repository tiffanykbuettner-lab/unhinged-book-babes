import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { AuthShell } from '../components/AuthShell'
import { authStyles } from '../lib/authStyles'

// Step 1 of resetting a password: send the reset email.
export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function sendReset(event) {
    event.preventDefault()
    setSending(true)
    setError('')
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setSending(false)
    if (resetError) {
      setError(/rate limit/i.test(resetError.message)
        ? 'Too many reset emails were requested. Please wait a few minutes and try again.'
        : resetError.message)
      return
    }
    // Same message whether or not the email has an account, so nobody can use this to check emails.
    setSent(true)
  }

  return (
    <AuthShell title="Forgot your password? 🔑">
      {sent ? (
        <>
          <p style={authStyles.text}>
            If <strong>{email.trim()}</strong> has an account, a reset link is on its way. Open the email and click the link to choose a new password.
          </p>
          <p style={{ ...authStyles.text, fontSize: '13px', ...authStyles.muted }}>
            It can take a minute or two. Check your spam folder if you don't see it.
          </p>
        </>
      ) : (
        <form onSubmit={sendReset}>
          <p style={authStyles.text}>Enter the email you sign in with and we'll send you a link to choose a new password.</p>
          {error && <div role="alert" style={authStyles.error}>{error}</div>}
          <label style={authStyles.label} htmlFor="forgot-email">Email</label>
          <input id="forgot-email" type="email" value={email} onChange={event => setEmail(event.target.value)}
            required placeholder="you@example.com" autoComplete="email" style={authStyles.input} />
          <button type="submit" disabled={sending} style={{ ...authStyles.button, marginTop: '20px' }}>
            {sending ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
      <p style={authStyles.footer}>
        <Link to="/login" style={authStyles.link}>← Back to sign in</Link>
      </p>
    </AuthShell>
  )
}
