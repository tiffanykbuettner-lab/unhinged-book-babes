// Shared look for the sign-in style pages, in The Book Cellar's
// wine / cream / antique-gold colors.

export const authStyles = {
  text: { color: '#f4e9df', fontSize: '15px', lineHeight: 1.6, marginTop: 0 },
  muted: { color: '#b8a4b0', fontSize: '13px' },
  label: { display: 'block', color: '#f0d7a1', fontWeight: 600, marginBottom: '6px', fontSize: '13px', letterSpacing: '0.02em' },
  input: {
    width: '100%', padding: '11px 12px', borderRadius: '10px', border: '1px solid rgba(214,183,121,0.32)',
    background: '#1b1018', color: '#fff6eb', fontSize: '15px', boxSizing: 'border-box', outline: 'none',
    marginBottom: '14px', fontFamily: 'inherit',
  },
  button: {
    width: '100%', padding: '12px', borderRadius: '10px', background: '#d6b779', color: '#28121f',
    border: 'none', fontSize: '16px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  },
  error: {
    background: 'rgba(226,124,134,0.12)', border: '1px solid rgba(226,124,134,0.45)', borderRadius: '10px',
    padding: '12px', marginBottom: '16px', color: '#f3b3b9', fontSize: '14px',
  },
  footer: { textAlign: 'center', marginTop: '20px', fontSize: '14px', color: '#b8a4b0' },
  link: { color: '#d6b779', fontWeight: 600 },
}
