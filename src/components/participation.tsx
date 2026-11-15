'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { request, useActions } from '@/lib/client-api';
import { bogota } from '@/lib/domain';
import type { ParticipationPlayer, ParticipationReport } from '@/lib/types';
import { Icon } from './icons';
import { useConfirm } from './confirmation';

export function ParticipationSummary() {
  const [report, setReport] = useState<ParticipationReport | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void request('participation', null).then(data => { if (active) { setReport(data); setFailed(false); } })
        .catch(() => { if (active) { setReport(null); setFailed(true); } });
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  return <Link className={`participation-summary ${report?.review_count ? 'participation-summary--review' : ''}`} href="/admin/participacion">
    <Icon name="users" /><div><strong>Participación y grupos</strong><span>{failed ? 'No pudimos revisar las alertas. Abre para reintentar.' : !report ? 'Consultando asistencia…' : report.review_count ? `${report.review_count} personas acumulan 3 o más faltas consecutivas. Revisar.` : 'Consulta quiénes asisten más y administra el grupo de frecuentes.'}</span></div><Icon name="arrow" />
  </Link>;
}

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
const reasonLabel = { PRESENT: 'Asistió', CANCELLED: 'Baja avisada', NO_SIGNUP: 'No se anotó', WAITING: 'En espera', ABSENT: 'Ausente' };

export function ParticipationScreen() {
  const confirm = useConfirm();
  const [report, setReport] = useState<ParticipationReport | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [manualReminder, setManualReminder] = useState(false);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const version = ++sequence.current;
    try {
      const data: ParticipationReport = await request('participation', null);
      if (version === sequence.current) { setReport(data); setError(''); }
    } catch (e) {
      if (version === sequence.current) { setReport(null); setError(e instanceof Error ? e.message : 'Sin conexión'); }
      throw e;
    }
  }, []);
  useEffect(() => {
    let active = true;
    const version = ++sequence.current;
    void request('participation', null).then(data => { if (active && version === sequence.current) { setReport(data); setError(''); } })
      .catch(e => { if (active && version === sequence.current) setError(e instanceof Error ? e.message : 'Sin conexión'); });
    const refresh = () => { void load().catch(() => {}); };
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [load]);
  const { run, busy, notice } = useActions(null, load);

  async function changeGroup(person: ParticipationPlayer, frequent: boolean) {
    const message = frequent
      ? `¿Marcar a ${person.name} como frecuente? Se conserva su historial y la racha se empezará a contar desde este nuevo ingreso. Añádelo o verifica su pertenencia al grupo de WhatsApp manualmente.`
      : `${person.name} acumula ${person.consecutive_absences} faltas consecutivas. ¿Pasarlo al grupo raíz? Se conservan su ficha, acceso, historial y saldos. Retirarlo del grupo de frecuentes de WhatsApp será una tarea manual.`;
    if (!await confirm(message)) return;
    const result = await run('set_frequency_group', {
      player_id: person.id, frequent, expected_revision: person.group_revision,
      expected_absences: person.consecutive_absences, expected_last_match_id: person.last_match_id
    });
    if (result?.changed) setManualReminder(true);
  }

  const visible = report?.players.filter(p => normalize(p.name).includes(normalize(search)) &&
    (filter === 'all' || filter === 'review' && p.needs_review || filter === 'frequent' && p.frequent || filter === 'root' && !p.frequent)) ?? [];
  return <div className="participation-page">
    <Link className="participation-inline-link" href="/"><Icon name="arrow" className="back-arrow" />Volver a partidos</Link>
    <div className="section-heading"><div><h1>Participación y grupos</h1><p className="muted">Asistencia real, decisiones del organizador. Solo visible para administración.</p></div><button type="button" className="secondary" disabled={busy} onClick={() => { void load().catch(() => {}); }}><Icon name="refresh" />Actualizar datos</button></div>
    {notice && <p className={`notice ${notice.startsWith('No quedó') ? 'notice--error' : ''}`} role="status">{notice}</p>}
    {busy && <p className="notice" role="status">Guardando… Espera la confirmación del servidor.</p>}
    {manualReminder && <p className="warning">El grupo se actualizó en la app. Revisa su estado actual y ajusta manualmente los grupos de WhatsApp. No elimines a la persona del grupo raíz.</p>}
    {error ? <section className="card"><h2>No pudimos consultar la participación</h2><p className="notice notice--error" role="alert">{error}. Si no has ingresado como organizador, hazlo desde el inicio. Si perdiste conexión, vuelve a intentarlo.</p><button type="button" onClick={() => { void load().catch(() => {}); }}>Reintentar</button></section> : !report ? <div className="skeleton-card" role="status" aria-label="Cargando participación"><span /><span /><span /></div> : <>
      <div className="participation-totals"><div><strong>{report.frequent_count}</strong><span>Frecuentes</span></div><div><strong>{report.root_count}</strong><span>Solo grupo raíz</span></div><div><strong>{report.review_count}</strong><span>Casos a revisar</span></div></div>
      {report.review_count > 0 && <section className="participation-review" aria-label="Aviso de faltas consecutivas"><Icon name="shield" /><div><h2>Hay permanencias por revisar</h2><p>{report.review_count} personas del grupo de frecuentes llevan 3 o más partidos seguidos sin asistir. Nadie cambia de grupo automáticamente.</p><button type="button" onClick={() => setFilter('review')}>Ver casos a revisar</button></div></section>}
      <details className="helper-details participation-policy"><summary>Cómo se calcula la frecuencia</summary><p>Solo cuentan partidos finalizados con registro revisado y hora real de inicio. El ranking conserva la asistencia desde el alta de cada jugador. La racha se cuenta desde su último ingreso a frecuentes, por orden de juego, no por cuándo se cerró el registro.</p><p>Toda no asistencia cuenta para el aviso: no anotarse, baja avisada, ausencia o quedar en espera. Una asistencia corta la racha. Esto no genera cobros ni un descenso automático. Al volver a frecuentes empieza una racha nueva, sin borrar el historial.</p><p>Los cambios de WhatsApp son manuales: esta app no añade ni expulsa personas de grupos reales.</p></details>
      {report.reviewed_matches === 0 && <p className="notice">Aún no hay partidos finalizados con asistencia revisada. No se generan faltas a partir de convocatorias abiertas o registros incompletos.</p>}
      <section className="participation-ranking" aria-labelledby="participation-ranking-title"><h2 id="participation-ranking-title">Ranking de asistencia</h2><p className="muted">Primero quienes han asistido a más partidos; el porcentaje ayuda a contextualizar. No modifica cupos ni prioridad de titularidad.</p>
        <label htmlFor="participation-search">Buscar jugador en participación</label><div className="search-field"><Icon name="search" /><input id="participation-search" type="search" placeholder="Nombre o apellido" value={search} onChange={e => setSearch(e.target.value)} autoComplete="off" /></div>
        <div className="filter-chips" aria-label="Filtrar participación">{[['all', 'Todos'], ['frequent', 'Frecuentes'], ['root', 'Grupo raíz'], ['review', 'Revisar']].map(([key, label]) => <button type="button" className="secondary" aria-pressed={filter === key} key={key} onClick={() => setFilter(key)}>{label}{key === 'review' && <span className="count-badge" aria-hidden="true">{report.review_count}</span>}</button>)}</div>
        {!visible.length && <div className="empty-state"><Icon name="users" /><strong>Sin jugadores con este filtro</strong><p>Prueba otro nombre o selecciona Todos.</p></div>}
        <div className="participation-players">{visible.map(p => <article key={p.id} className={`participation-player ${p.needs_review ? 'participation-player--review' : ''}`} data-testid={`participation-player-${p.id}`}>
          <div className="participation-person"><span className="participation-rank" aria-label={p.total_matches ? `Posición ${p.rank}` : 'Sin datos de asistencia'}>{p.total_matches ? p.rank : '—'}</span><div><h3>{p.name}</h3><span className="group-label">{p.frequent ? 'Frecuentes' : 'Grupo raíz'}</span></div>{p.needs_review && <span className="review-label">Revisar permanencia</span>}</div>
          <dl className="participation-metrics"><div><dt>Asistencias</dt><dd>{p.attended_matches}/{p.total_matches}</dd></div><div><dt>Porcentaje</dt><dd>{p.attendance_percentage === null ? 'Sin datos' : `${p.attendance_percentage.toLocaleString('es-CO', { maximumFractionDigits: 1 })}%`}</dd></div><div><dt>Faltas seguidas</dt><dd>{p.frequent ? p.consecutive_absences : 'No activa'}</dd></div></dl>
          <details className="helper-details"><summary>Ver últimos partidos</summary>{p.recent_matches.length ? <ul className="participation-recent">{p.recent_matches.map(m => <li key={m.id}><Icon name={m.attended ? 'check' : 'clock'} /><div><strong>{m.title}</strong><small>{bogota(m.played_at)}</small></div><span>{reasonLabel[m.reason]}</span></li>)}</ul> : <p>Sin partidos revisados desde su alta.</p>}{p.frequent_since && <p>Racha de frecuentes desde: {bogota(p.frequent_since)}.</p>}</details>
          {p.needs_review && <button type="button" className="secondary danger wide-action" disabled={busy} onClick={() => { void changeGroup(p, false); }} aria-label={`Mover ${p.name} al grupo raíz`}>Mover al grupo raíz<Icon name="arrow" /></button>}
          {!p.frequent && <button type="button" className="secondary wide-action" disabled={busy} onClick={() => { void changeGroup(p, true); }} aria-label={`Marcar ${p.name} como frecuente`}>Marcar como frecuente<Icon name="plus" /></button>}
          {p.last_group_change && <p className="participation-change-note">Grupo actualizado en la app el {bogota(p.last_group_change.changed_at)}. El ajuste de WhatsApp se hace manualmente; la ficha y su historial se conservan.</p>}
        </article>)}</div>
      </section>
      <section className="card"><h2>Historial de cambios de grupo</h2>{report.group_changes.length ? report.group_changes.map(change => <div className="row participation-change" key={change.id}><div><strong>{change.name}: {change.to_frequent ? 'ingreso a frecuentes' : 'pasó al grupo raíz'}</strong><small>{bogota(change.changed_at)} · {change.author_name}</small><small>{change.to_frequent ? 'Decisión manual del organizador.' : `${change.absence_streak} faltas consecutivas al tomar la decisión.`}</small></div></div>) : <p className="muted">Todavía no se han registrado cambios de grupo.</p>}</section>
    </>}
  </div>;
}
