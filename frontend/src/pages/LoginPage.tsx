import { useState, useRef, useEffect } from 'react'
import { Button, ErrorBanner, Input, Logo } from '../components/ui'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

interface LoginPageProps {
  onLogin: (password: string) => Promise<void>
  error: string | null
}

export function LoginPage({ onLogin, error }: LoginPageProps) {
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useDocumentTitle('Sign in')

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password || loading) return
    setLoading(true)
    await onLogin(password)
    setLoading(false)
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-black p-4 text-white">
      <form onSubmit={handleSubmit} className="w-full max-w-xs space-y-4">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <Logo className="h-8 w-8 text-zinc-200" />
          <h1 className="text-2xl font-bold tracking-tight">yui</h1>
        </div>
        {error && <ErrorBanner>{error}</ErrorBanner>}
        <Input ref={inputRef} type="password" aria-label="Password" placeholder="Password" autoComplete="current-password"
          className="h-10" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" variant="primary" className="h-10 w-full" disabled={!password || loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </div>
  )
}
