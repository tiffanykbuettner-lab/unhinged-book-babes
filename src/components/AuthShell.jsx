// Page frame for the sign-in style pages, matching the existing login page.

export function AuthShell({ title, children }) {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(135deg, #faf5fc 0%, #f3e8ff 100%)', padding: '24px', fontFamily: 'Georgia, serif',
    }}>
      <div style={{ marginBottom: '32px', textAlign: 'center' }}>
        <div style={{ fontSize: '48px', marginBottom: '8px' }}>📚</div>
        <h1 style={{ fontSize: '28px', color: '#4a2c6b', margin: 0, fontWeight: 'bold' }}>Unhinged Book Babes</h1>
        <p style={{ color: '#8b5e83', marginTop: '8px', fontSize: '15px' }}>Your private library, shared with your people.</p>
      </div>
      <div style={{
        background: '#fff', borderRadius: '16px', padding: '32px', width: '100%', maxWidth: '400px',
        boxShadow: '0 4px 24px rgba(74,44,107,0.08)',
      }}>
        <h2 style={{ color: '#4a2c6b', marginTop: 0, marginBottom: '20px', fontSize: '20px' }}>{title}</h2>
        {children}
      </div>
    </div>
  )
}
