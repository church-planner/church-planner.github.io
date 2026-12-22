import { optionalRoles } from '../logic/roster'
import { useState } from 'react'
import { t } from '../i18n'
import { remove, uid, update, useDB } from '../store'
import type { Team } from '../types'
import { Field, Modal, byName, fullName } from '../ui'

interface Line {
  key: string
  /** The name it had when the window opened; empty for a new role. */
  was: string
  name: string
  always: boolean
  /** The person who usually takes it, or empty. */
  usual: string
}

/** One team: its name and its roles, one per line. Renaming a role renames it on every plan too. */
export default function TeamEditor({ team, onClose }: { team: Team; onClose: () => void }) {
  const db = useDB()
  const isNew = !db.teams.some((x) => x.id === team.id)
  const [name, setName] = useState(team.name)
  const [lines, setLines] = useState<Line[]>(() =>
    team.positions.map((p) => ({ key: uid(), was: p, name: p, always: !optionalRoles(team).includes(p), usual: team.usual?.[p] ?? '' })),
  )
  const [adding, setAdding] = useState('')
  const [error, setError] = useState('')
  const used = (role: string) => db.plans.reduce((n, p) => n + p.assignments.filter((a) => a.teamId === team.id && a.position === role).length, 0)
  const patch = (key: string, change: Partial<Line>) => setLines((list) => list.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const move = (i: number, by: -1 | 1) =>
    setLines((list) => {
      const next = [...list]
      const j = i + by
      if (j < 0 || j >= next.length) return list
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const add = () => {
    const role = adding.trim()
    if (!role) return
    if (lines.some((l) => l.name.trim().toLowerCase() === role.toLowerCase())) return setError(t('That role is already in this team.'))
    setLines((list) => [...list, { key: uid(), was: '', name: role, always: name.trim().toLowerCase() !== 'service', usual: '' }])
    setAdding('')
    setError('')
  }

  const saveTeam = () => {
    const clean = lines.map((l) => ({ ...l, name: l.name.trim() })).filter((l) => l.name)
    const names = clean.map((l) => l.name.toLowerCase())
    if (new Set(names).size !== names.length) return setError(t('Two roles have the same name.'))
    if (!name.trim()) return
    update((d) => {
      const next: Team = { id: team.id, name: name.trim(), positions: clean.map((l) => l.name), optional: clean.filter((l) => !l.always).map((l) => l.name), usual: Object.fromEntries(clean.filter((l) => l.usual).map((l) => [l.name, l.usual])) }
      const i = d.teams.findIndex((x) => x.id === team.id)
      if (i >= 0) d.teams[i] = next
      else d.teams.push(next)
      // A renamed role keeps the people already scheduled in it.
      const renamed = new Map(clean.filter((l) => l.was && l.was !== l.name).map((l) => [l.was, l.name]))
      if (renamed.size)
        for (const p of d.plans)
          for (const a of p.assignments) if (a.teamId === team.id && renamed.has(a.position)) a.position = renamed.get(a.position)!
    })
    onClose()
  }

  return (
    <Modal title={isNew ? t('Add team') : t('Edit team')} onClose={onClose}>
      <form
        className="stack team-editor"
        onSubmit={(e) => {
          e.preventDefault()
          saveTeam()
        }}
      >
        <Field label={t('Team name')}>
          <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus={isNew} maxLength={40} />
        </Field>

        <div>
          <span className="label">{t('Roles')}</span>
          {lines.length === 0 && <p className="muted small">{t('No roles yet. Add the first one below.')}</p>}
          <ul className="role-lines">
            {lines.map((l, i) => (
              <li key={l.key}>
                <input value={l.name} aria-label={t('Role')} maxLength={40} onChange={(e) => patch(l.key, { name: e.target.value })} />
                <label className="every" title={t('Counts as an open spot on every service until someone is scheduled.')}>
                  <input type="checkbox" checked={l.always} onChange={(e) => patch(l.key, { always: e.target.checked })} />
                  <span>{t('Every service')}</span>
                </label>
                <button type="button" className="ghost sm" aria-label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="ghost sm" aria-label={t('Move down')} disabled={i === lines.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button
                  type="button"
                  className="ghost sm danger"
                  aria-label={t('Remove')}
                  onClick={() => {
                    const n = l.was ? used(l.was) : 0
                    if (n && !confirm(t('{role} is used {n} times on your plans. Those people stay scheduled. Remove the role from the team?', { role: l.name, n }))) return
                    setLines((list) => list.filter((x) => x.key !== l.key))
                  }}
                >
                  ✕
                </button>
                <select className="usual" value={l.usual} aria-label={t('Who usually takes {role}', { role: l.name })} onChange={(e) => patch(l.key, { usual: e.target.value })}>
                  <option value="">{t('Nobody in particular')}</option>
                  {db.people.filter((x) => x.status === 'member').sort(byName).map((x) => <option key={x.id} value={x.id}>{t('Usually {name}', { name: fullName(x) })}</option>)}
                </select>
              </li>
            ))}
          </ul>
          <div className="row role-add">
            <input
              className="grow"
              value={adding}
              placeholder={t('Add a role, e.g. Guitar')}
              aria-label={t('Add a role')}
              maxLength={40}
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  add()
                }
              }}
            />
            <button type="button" onClick={add} disabled={!adding.trim()}>{t('Add')}</button>
          </div>
          <p className="muted small">{t('Untick “Every service” for a role you only fill now and then. It stops counting as an open spot.')} {t('Pick who usually takes a role and new plans start with them in it.')}</p>
        </div>

        {error && <p className="notice bad" role="alert">{error}</p>}

        <div className="form-actions">
          {isNew ? (
            <span />
          ) : (
            <button
              type="button"
              className="ghost danger"
              onClick={() => {
                if (!confirm(t('Delete the {name} team? Its scheduled assignments are removed from all plans.', { name: team.name }))) return
                update((d) => d.plans.forEach((p) => (p.assignments = p.assignments.filter((a) => a.teamId !== team.id))))
                remove('teams', team.id)
                onClose()
              }}
            >
              {t('Delete team')}
            </button>
          )}
          <button className="primary">{t('Save')}</button>
        </div>
      </form>
    </Modal>
  )
}
