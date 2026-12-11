import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Login from './pages/Login'
import Signup from './pages/Signup'
import Library from './pages/Library'
import Friends from './pages/Friends'
import Wishlist from './pages/Wishlist'
import Pending from './pages/Pending'
import Profile from './pages/Profile'
import Layout from './components/Layout'
import Import from './pages/Import'
import TBR from './pages/TBR'
import Sommelier from './pages/Sommelier'
import GoodreadsImport from './pages/GoodreadsImport'
import GoodreadsReview from './pages/GoodreadsReview'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Tracker from './pages/Tracker'

function ImportWrapper() {
  const navigate = useNavigate()
  return <Import onDone={() => navigate('/')} />
}

function App() {
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
    })
    return () => subscription.unsubscribe()
  }, [])

  if (session === undefined) return null

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={!session ? <Login /> : <Navigate to="/" />} />
        <Route path="/signup" element={!session ? <Signup /> : <Navigate to="/" />} />
        <Route path="/forgot-password" element={!session ? <ForgotPassword /> : <Navigate to="/" />} />
        {/* The reset email's link signs you in, so this page must open whether or not you're signed in */}
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/import" element={session ? <ImportWrapper /> : <Navigate to="/login" />} />
        <Route element={session ? <Layout /> : <Navigate to="/login" />}>
          <Route path="/" element={<Library />} />
          <Route path="/friends" element={<Friends />} />
          <Route path="/wishlist" element={<Wishlist />} />
          <Route path="/pending" element={<Pending />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/tbr" element={<TBR />} />
          <Route path="/sommelier" element={<Sommelier />} />
          <Route path="/tracker" element={<Tracker />} />
          <Route path="/goodreads-import" element={<GoodreadsImport />} />
          <Route path="/goodreads-review" element={<GoodreadsReview />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
