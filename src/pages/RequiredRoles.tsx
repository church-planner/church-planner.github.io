import type { Plan, Team } from '../types'
import { requiredFor, rotationTeams } from '../logic/roster'
import { t } from '../i18n'

export default function RequiredRoles({plan, teams, onChange}: {
  plan: Pick<Plan,'requiredRoles'|'assignments'|'micTeam'>
  teams: Team[]
  onChange: (roles: NonNullable<Plan['requiredRoles']>) => void
}) {
  return <details className="no-print">
    <summary>{t('Required roles for this service')}</summary>
    <p className="muted small">{t('Unchecked roles do not count as vacancies. Existing assignments stay in place.')}</p>
    {rotationTeams(plan, teams).map(team => {
      const required = requiredFor(plan, team)
      return <details className="role-fold" key={team.id}>
        <summary>{team.name} · {team.positions.filter(p => required.includes(p)).length}/{team.positions.length}</summary>
        {team.positions.map(role => <label className="row" style={{minHeight:44}} key={role}>
          <input type="checkbox" checked={required.includes(role)} onChange={e =>
            onChange({...plan.requiredRoles, [team.id]: e.target.checked ? [...required,role] : required.filter(r=>r!==role)})}/>
          {role}
        </label>)}
      </details>
    })}
    {Object.keys(plan.requiredRoles ?? {}).length > 0 &&
      <button type="button" className="ghost sm" onClick={()=>onChange({})}>{t('Use team defaults')}</button>}
  </details>
}
