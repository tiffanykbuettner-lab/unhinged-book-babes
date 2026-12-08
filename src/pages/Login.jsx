import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Link } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { authStyles } from '../lib/authStyles'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleLogin(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError(error.message)
    setLoading(false)
  }

  return (
    <AuthShell title="Welcome back">
      {error && <div role="alert" style={authStyles.error}>{error}</div>}

      <form onSubmit={handleLogin}>
        <label style={authStyles.label} htmlFor="login-email">Email</label>
        <input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
          required placeholder="you@example.com" autoComplete="email" style={authStyles.input} />

        <label style={authStyles.label} htmlFor="login-password">Password</label>
        <input id="login-password" type="password" value={password} onChange={e => setPassword(e.target.value)}
          required placeholder="••••••••" autoComplete="current-password" style={{ ...authStyles.input, marginBottom: '8px' }} />

        <div style={{ textAlign: 'right', marginBottom: '20px' }}>
          <Link to="/forgot-password" style={{ ...authStyles.link, fontWeight: 500, fontSize: '13px' }}>Forgot password?</Link>
        </div>

        <button type="submit" disabled={loading} style={authStyles.button}>
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
      </form>

      <p style={authStyles.footer}>
        Don't have an account?{' '}
        <Link to="/signup" style={authStyles.link}>Sign up</Link>
      </p>
    </AuthShell>
  )
}
