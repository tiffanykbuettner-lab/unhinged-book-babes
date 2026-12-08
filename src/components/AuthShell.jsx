// Page frame for the sign-in style pages (sign in, sign up, forgot / reset
// password), using The Book Cellar logo and colors from the main app.

export function AuthShell({ title, children }) {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(circle at 50% 0%, #3a1d30 0%, #1b1018 65%)', padding: '24px',
      fontFamily: 'var(--sans)', color: 'var(--cream)',
    }}>
      <div style={{ marginBottom: '28px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <span className="app-brand-mark" aria-hidden="true" style={{ width: '56px', height: '56px', fontSize: '30px', marginBottom: '14px' }}>B</span>
        <h1 style={{ fontFamily: 'var(--heading)', fontSize: '30px', color: 'var(--cream)', margin: 0, fontWeight: 600 }}>The Book Cellar</h1>
        <p style={{ color: 'var(--gold)', marginTop: '8px', fontSize: '11px', letterSpacing: '0.15em', textTransform: 'uppercase' }}>
          A private literary hideaway
        </p>
      </div>
      <div style={{
        background: '#281722', border: '1px solid rgba(214,183,121,0.22)', borderRadius: '16px', padding: '32px',
        width: '100%', maxWidth: '400px', boxSizing: 'border-box', boxShadow: '0 14px 36px rgba(0,0,0,0.3)',
      }}>
        <h2 style={{ fontFamily: 'var(--heading)', color: 'var(--cream)', marginTop: 0, marginBottom: '20px', fontSize: '22px', fontWeight: 600 }}>{title}</h2>
        {children}
      </div>
    </div>
  )
}
