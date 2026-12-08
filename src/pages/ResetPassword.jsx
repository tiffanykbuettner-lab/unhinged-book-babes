import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { AuthShell } from '../components/AuthShell'
import { authStyles } from '../lib/authStyles'

// Step 2 of resetting a password: the link in the email opens this page
// already signed in, and you choose a new password.
export default function ResetPassword() {
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking') // checking | ready | invalid | saved
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let settled = false
    const markReady = () => { settled = true; setStatus('ready') }

    // The reset link signs you in for this one purpose.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) markReady()
    })
    supabase.auth.getSession().then(({ data: { session } }) => { if (session) markReady() })

    // If no sign-in arrives, the link was used, expired or copied wrong.
    const timer = setTimeout(() => { if (!settled) setStatus('invalid') }, 4000)
    return () => { subscription.unsubscribe(); clearTimeout(timer) }
  }, [])

  async function savePassword(event) {
    event.preventDefault()
    setError('')
    if (password.length < 8) return setError('Please use at least 8 characters.')
    if (password !== confirm) return setError("The two passwords don't match.")

    setSaving(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (updateError) {
      setError(/same/i.test(updateError.message)
        ? 'That is your current password. Choose a different one, or just sign in.'
        : updateError.message)
      return
    }
    setStatus('saved')
    setTimeout(() => navigate('/'), 1500)
  }

  return (
    <AuthShell title="Choose a new password 🌸">
      {status === 'checking' && <p style={authStyles.text}>Checking your reset link…</p>}

      {status === 'invalid' && (
        <>
          <p style={authStyles.text}>This reset link has expired or was already used.</p>
          <p style={authStyles.footer}><Link to="/forgot-password" style={authStyles.link}>Send a new reset link</Link></p>
        </>
      )}

      {status === 'saved' && <p style={authStyles.text}>✓ Your password is updated. Taking you to your library…</p>}

      {status === 'ready' && (
        <form onSubmit={savePassword}>
          {error && <div role="alert" style={authStyles.error}>{error}</div>}
          <label style={authStyles.label} htmlFor="new-password">New password</label>
          <input id="new-password" type="password" value={password} onChange={event => setPassword(event.target.value)}
            required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" style={authStyles.input} />
          <label style={authStyles.label} htmlFor="confirm-password">Type it again</label>
          <input id="confirm-password" type="password" value={confirm} onChange={event => setConfirm(event.target.value)}
            required minLength={8} autoComplete="new-password" style={authStyles.input} />
          <button type="submit" disabled={saving} style={{ ...authStyles.button, marginTop: '6px' }}>
            {saving ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      )}
    </AuthShell>
  )
}
