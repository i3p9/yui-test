import { useCallback, useEffect, useState } from 'react'
import { checkPath, getConfig, updateConfig } from '../lib/api'
import type { Config, Library } from '../types'
import { Button, Checkbox, Drawer, ErrorBanner, Field, InlineConfirm, Input, Menu, Row, Section, Select } from './ui'

const emptyLibrary: Library = { path: '', name: '', mediaType: 'channel_archive', skip: false }

const FolderIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h6l2 2h10v11H3z" /></svg>
const HeartIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /></svg>

/** The folders YUI reads. Every change saves immediately. */
export function LibraryManager({ onChange }: { onChange?: () => void }) {
  const [config, setConfig] = useState<Config | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // null = closed, -1 = adding, otherwise the index being edited
  const [editing, setEditing] = useState<number | null>(null)
  const [removing, setRemoving] = useState<number | null>(null)
  const [form, setForm] = useState<Library>(emptyLibrary)

  const load = () => { getConfig().then(setConfig).catch((err) => setError(err.message)) }
  useEffect(load, [])

  const save = async (libraries: Library[]) => {
    if (!config) return false
    setSaving(true)
    setError(null)
    try {
      await updateConfig({ ...config, libraries })
      setConfig({ ...config, libraries })
      onChange?.()
      return true
    } catch (err: any) {
      setError(err.message)
      return false
    } finally {
      setSaving(false)
    }
  }

  const close = useCallback(() => setEditing(null), [])
  const open = (index: number) => {
    setForm(index === -1 ? emptyLibrary : config!.libraries[index])
    setEditing(index)
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!config || editing === null) return
    const check = await checkPath(form.path).catch(() => null)
    if (check && !check.ok) { setError(check.error); return }
    const libraries = editing === -1 ? [...config.libraries, form] : config.libraries.map((lib, i) => (i === editing ? form : lib))
    if (await save(libraries)) setEditing(null)
  }
  const confirmRemove = async (index: number) => {
    if (!config) return
    if (await save(config.libraries.filter((_, i) => i !== index))) setRemoving(null)
  }
  const setIncluded = (index: number, included: boolean) =>
    config && void save(config.libraries.map((lib, i) => (i === index ? { ...lib, skip: !included } : lib)))

  return (
    <Section id="folders" title="Folders">
      {error && <div className="p-3"><ErrorBanner onRetry={load}>{error}</ErrorBanner></div>}
      {config?.libraries.map((lib, index) => (
        removing === index ? (
          <InlineConfirm
            key={`${lib.path}-${index}`}
            message={<>Stop reading <span className="font-medium text-white">&ldquo;{lib.name}&rdquo;</span>? Files stay on disk.</>}
            confirmLabel="Remove"
            busy={saving}
            onConfirm={() => void confirmRemove(index)}
            onCancel={() => setRemoving(null)}
          />
        ) : (
          <Row key={`${lib.path}-${index}`} icon={lib.mediaType === 'liked_videos' ? <HeartIcon /> : <FolderIcon />}
            label={<span className={lib.skip ? 'text-zinc-500' : 'font-medium'}>{lib.name}</span>}
            detail={<span title={lib.path}>{lib.path}</span>}>
            <Checkbox label="Show in library" checked={!lib.skip} disabled={saving} onChange={(e) => setIncluded(index, e.target.checked)} />
            <Menu label={`${lib.name} options`} items={[
              { label: 'Edit', onSelect: () => open(index) },
              { label: 'Remove', onSelect: () => setRemoving(index), danger: true },
            ]} />
          </Row>
        )
      ))}
      <div className="px-2 py-1.5">
        <Button variant="ghost" onClick={() => open(-1)} disabled={!config}>+ Add folder</Button>
      </div>

      {editing !== null && (
        <Drawer title={editing === -1 ? 'Add folder' : 'Edit folder'} onClose={close}>
          <form className="space-y-4" onSubmit={submit}>
            {error && <ErrorBanner>{error}</ErrorBanner>}
            <Field label="Path on the server" hint={editing === -1 ? 'With Docker, the path inside the container, e.g. /media/channels' : undefined}>
              <Input autoFocus required className="font-mono" value={form.path} onChange={(e) => setForm({ ...form, path: e.target.value })} placeholder="/media/channels" />
            </Field>
            <Field label="Name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Channels" /></Field>
            <Field label="Contains">
              <Select className="w-full" value={form.mediaType} onChange={(e) => setForm({ ...form, mediaType: e.target.value })}>
                <option value="channel_archive">Channel folders</option>
                <option value="liked_videos">Liked videos</option>
              </Select>
            </Field>
            <div className="flex gap-2 pt-1">
              <Button type="submit" variant="primary" disabled={saving}>{editing === -1 ? 'Add folder' : 'Save'}</Button>
              <Button variant="ghost" onClick={close}>Cancel</Button>
            </div>
          </form>
        </Drawer>
      )}
    </Section>
  )
}
