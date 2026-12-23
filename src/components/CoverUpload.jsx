import { useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import { shrinkImage, UPLOAD_CACHE } from '../lib/shrinkImage'

export default function CoverUpload({ onUploaded, currentUrl }) {
  const fileRef = useRef(null)
  const cameraRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [preview, setPreview] = useState(currentUrl || null)

  async function handleFile(original) {
    if (!original) return
    setUploading(true)
    const file = await shrinkImage(original) // ~100 KB instead of a 2-6 MB phone photo
    const ext = file.name.split('.').pop()
    const filename = `cover_${Date.now()}.${ext}`
    const { error } = await supabase.storage
      .from('covers')
      .upload(filename, file, { contentType: file.type, upsert: true, cacheControl: UPLOAD_CACHE })

    if (error) {
      alert('Upload failed: ' + error.message)
      setUploading(false)
      return
    }

    const { data: { publicUrl } } = supabase.storage.from('covers').getPublicUrl(filename)
    setPreview(publicUrl)
    onUploaded(publicUrl)
    setUploading(false)
  }

  return (
    <div>
      {preview && (
        <div style={{ marginBottom: '12px', borderRadius: '10px', overflow: 'hidden', height: '160px', background: T.surface, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img src={preview} alt="Cover" style={{ height: '100%', objectFit: 'contain' }} />
        </div>
      )}
      <div style={{ display: 'flex', gap: '8px' }}>
        {/* Upload from files */}
        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
          onChange={e => handleFile(e.target.files[0])} />
        <button onClick={() => fileRef.current.click()} disabled={uploading}
          style={{ flex: 1, padding: '10px', borderRadius: '8px', background: 'rgba(138,73,104,0.18)', color: '#f4e9df', border: '1px solid rgba(214,183,121,0.35)', cursor: 'pointer', fontFamily: 'Georgia, serif', fontSize: '13px', fontWeight: 'bold' }}>
          {uploading ? 'Uploading...' : '🖼️ Upload Photo'}
        </button>

        {/* Take photo with camera */}
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
          onChange={e => handleFile(e.target.files[0])} />
        <button onClick={() => cameraRef.current.click()} disabled={uploading}
          style={{ flex: 1, padding: '10px', borderRadius: '8px', background: 'rgba(138,73,104,0.18)', color: '#f4e9df', border: '1px solid rgba(214,183,121,0.35)', cursor: 'pointer', fontFamily: 'Georgia, serif', fontSize: '13px', fontWeight: 'bold' }}>
          {uploading ? '...' : '📷 Take Photo'}
        </button>
      </div>
    </div>
  )
}