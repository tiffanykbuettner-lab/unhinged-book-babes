// Shared look for the sign-in style pages (forgot / reset password),
// matching the existing login page.

export const authStyles = {
  text: { color: '#4a2c6b', fontSize: '15px', lineHeight: 1.6, marginTop: 0 },
  label: { display: 'block', color: '#4a2c6b', fontWeight: 'bold', marginBottom: '6px', fontSize: '14px' },
  input: {
    width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #d8c5e0',
    fontSize: '15px', boxSizing: 'border-box', outline: 'none', marginBottom: '14px',
  },
  button: {
    width: '100%', padding: '12px', borderRadius: '8px', background: '#4a2c6b', color: '#fff',
    border: 'none', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif',
  },
  error: {
    background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '12px',
    marginBottom: '16px', color: '#dc2626', fontSize: '14px',
  },
  footer: { textAlign: 'center', marginTop: '20px', fontSize: '14px', color: '#6b7280' },
  link: { color: '#8b5e83', fontWeight: 'bold' },
}
