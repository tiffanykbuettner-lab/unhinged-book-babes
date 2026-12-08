import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Link } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { authStyles } from '../lib/authStyles'

export default function Signup() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  async function handleSignup(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (error) { setError(error.message); setLoading(false); return }
    if (data.user) {
          await supabase.from('profiles').upsert({
            id: data.user.id,
            display_name: displayName,
            role: 'member'
          })
      }
    setSuccess(true)
    setLoading(false)
  }

  if (success) return (
    <AuthShell title="You're in!">
      <p style={authStyles.text}>Check your email to confirm your account, then come back to sign in.</p>
      <p style={authStyles.footer}><Link to="/login" style={authStyles.link}>Back to Sign In</Link></p>
    </AuthShell>
  )

  return (
    <AuthShell title="Join the club">
      {error && <div role="alert" style={authStyles.error}>{error}</div>}

      <form onSubmit={handleSignup}>
        <label style={authStyles.label} htmlFor="signup-name">Your Name</label>
        <input id="signup-name" type="text" value={displayName} onChange={e => setDisplayName(e.target.value)}
          required placeholder="What should we call you?" autoComplete="name" style={authStyles.input} />

        <label style={authStyles.label} htmlFor="signup-email">Email</label>
        <input id="signup-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
          required placeholder="you@example.com" autoComplete="email" style={authStyles.input} />

        <label style={authStyles.label} htmlFor="signup-password">Password</label>
        <input id="signup-password" type="password" value={password} onChange={e => setPassword(e.target.value)}
          required placeholder="••••••••" minLength={6} autoComplete="new-password" style={{ ...authStyles.input, marginBottom: '22px' }} />

        <button type="submit" disabled={loading} style={authStyles.button}>
          {loading ? 'Creating your account...' : 'Create Account'}
        </button>
      </form>

      <p style={authStyles.footer}>
        Already have an account?{' '}
        <Link to="/login" style={authStyles.link}>Sign in</Link>
      </p>
    </AuthShell>
  )
}
