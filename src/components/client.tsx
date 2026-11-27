'use client';

import { Fragment, useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { bogota, money, roleName, splitCost, whatsapp } from '@/lib/domain';
import type { Attendance, Match, MatchView, Registration } from '@/lib/types';
import { Icon, type IconName } from './icons';
import { useConfirm } from './confirmation';
import { PromotionRejected, PromotionSessionChanged, request, useActions, type Args } from '@/lib/client-api';
import { ParticipationSummary } from './participation';
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget));
}
function Notice({ children }: { children: ReactNode }) {
  const problem = typeof children === 'string' && /No quedó|Sin conexión|inválid|Falta |No fue|No se|Revisa/i.test(children);
  const saving = typeof children === 'string' && /^(Guardando|Ingresando)/.test(children);
  return children ? <p className={`notice ${problem ? 'notice--error' : ''}`} role="status" aria-live="polite"><Icon name={problem || saving ? 'refresh' : 'check'} /><span>{children}</span></p> : null;
}
function Card({ title, children, className = '', id }: { title: string; children: ReactNode; className?: string; id?: string }) { return <section id={id} className={`card ${className}`}><h2>{title}</h2>{children}</section>; }
function Button({ children, onClick, disabled, danger, pressed }: { children: ReactNode; onClick?: () => void; disabled?: boolean; danger?: boolean; pressed?: boolean }) {
  return <button type="button" className={danger ? 'secondary danger' : 'secondary'} disabled={disabled} aria-pressed={pressed} onClick={onClick}>{children}</button>;
}
function Avatar({ name }: { name: string }) { return <span className="avatar" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('')}</span>; }
function EmptyState({ title, children }: { title: string; children: ReactNode }) { return <div className="empty-state"><Icon name="ball" /><strong>{title}</strong><p>{children}</p></div>; }
const statusLabel = { ABIERTO: 'Convocatoria abierta', CERRADO_CANDADO: 'Lista oficial', EN_CANCHA_COBRO: 'En cancha', FINALIZADO: 'Finalizado' };
function DateBadge({ date }: { date: string }) {
  const d = new Date(date);
  return <span className="date-badge" aria-hidden="true"><span>{new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', month: 'short' }).format(d).replace('.', '')}</span><strong>{new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit' }).format(d)}</strong></span>;
}
function PlayerSelect({ name, players, label, optional = false, defaultValue = '' }: { name: string; players: { player_id: string; name: string }[]; label: string; optional?: boolean; defaultValue?: string }) {
  const id = useId();
  return <div><label htmlFor={id}>{label}</label><select id={id} name={name} defaultValue={defaultValue} required={!optional}><option value="">{optional ? 'Crear jugador nuevo' : 'Seleccionar…'}</option>{players.map(p => <option key={p.player_id} value={p.player_id}>{p.name}</option>)}</select></div>;
}

export function Home() {
  const router = useRouter();
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [authNotice, setAuthNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const load = useCallback(async () => {
    try { const data = await request('list', null); setMatches(data.matches); }
    catch { setMatches(null); }
  }, []);
  useEffect(() => { const controller = new AbortController(); void request('list', null).then(d => { if (!controller.signal.aborted) setMatches(d.matches); }).catch(() => {}).finally(() => { if (!controller.signal.aborted) setLoading(false); }); return () => controller.abort(); }, []);
  const { run, busy, notice } = useActions(null, load);
  async function login(e: FormEvent<HTMLFormElement>) {
    const data = fields(e); setAuthNotice('Ingresando…');
    try {
      const res = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const result = await res.json(); if (!res.ok) throw new Error(result.error);
      setAuthNotice(''); await load();
    } catch (e) { setAuthNotice(e instanceof Error ? e.message : 'Sin conexión'); }
  }
  return <>
    <section className={`hero ${matches ? 'hero--dashboard' : ''}`}><div><h1>{matches ? <>Tu semana tiene<br /><em>partido.</em></> : <>Menos mensajes.<br /><em>Más fútbol.</em></>}</h1><p>{matches ? 'Convoca, juega y deja las cuentas claras.' : 'Organiza el partido de siempre. Cupos, minutos y efectivo, en un solo lugar.'}</p><div className="hero-facts"><span><Icon name="clock" />60 minutos</span><span><Icon name="cash" />Solo efectivo</span><span><Icon name="pin" />Bogotá</span></div></div><div className="pitch-art" aria-hidden="true"><span className="pitch-circle" /><span className="pitch-line" /><span className="pitch-box" /><Icon name="ball" /></div></section>
    {loading ? <div className="skeleton-card" aria-label="Cargando tus partidos" role="status"><span /><span /><span /></div> : matches === null ? <div className="login-layout"><Card title="Acceso del organizador"><p>Tu equipo te espera. Ingresa para organizar el próximo encuentro.</p><form onSubmit={login}><label>Correo<input name="email" type="email" inputMode="email" autoComplete="username" placeholder="tu@correo.com" required /></label><label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label><button disabled={authNotice === 'Ingresando…'}>{authNotice === 'Ingresando…' ? 'Ingresando…' : 'Ingresar'}<Icon name="arrow" /></button></form><Notice>{authNotice}</Notice></Card><div className="player-hint"><Icon name="users" /><div><strong>¿Vienes a jugar?</strong><p>Abre el enlace del partido que recibiste en WhatsApp. No necesitas cuenta ni contraseña.</p></div></div></div> : <>
      <ParticipationSummary />
      <div className="section-heading"><h2>Tus partidos<span className="count-badge">{matches.length}</span></h2><button type="button" aria-expanded={showCreate} aria-controls="create-match" onClick={() => setShowCreate(!showCreate)}><Icon name="plus" />Nuevo partido</button></div>
      {!matches.length && <EmptyState title="Aquí empieza el próximo partido">Crea tu primera convocatoria y comparte los enlaces con tu equipo.</EmptyState>}
      <div className="match-grid">{matches.map(m => <Link className={`match-link ${m.status === 'FINALIZADO' ? 'match-link--finished' : ''}`} key={m.id} href={`/p/${m.id}`}><DateBadge date={m.starts_at} /><div className="match-link-content"><span className={`status-badge status-badge--${m.status.toLowerCase()}`}>{statusLabel[m.status]}</span><h3>{m.title}</h3><p>{bogota(m.starts_at)}<br />{m.location}</p><span className="match-link-bottom">{money(m.cost)} · {m.starter_limit} + {m.sub_limit} cupos<span>Abrir<Icon name="arrow" /></span></span></div></Link>)}</div>
      <div id="create-match" hidden={!showCreate}><Card title="Crear convocatoria"><form onSubmit={async e => {
        const d = fields(e); const result = await run('create', { ...d, starts_at: `${d.starts_at}:00-05:00`, locks_at: `${d.locks_at}:00-05:00`, cost: Number(d.cost), sub_limit: Number(d.sub_limit) });
        if (result?.id) router.push(`/p/${result.id}`);
      }}><label>Nombre<input name="title" defaultValue="Fútbol semanal" required maxLength={100} /></label><label>Cancha<input name="location" placeholder="Nombre o dirección de la cancha" required maxLength={160} /></label><div className="two"><label>Inicio (hora Bogotá)<input name="starts_at" type="datetime-local" required /></label><label>Cierra la convocatoria (hora Bogotá)<input name="locks_at" type="datetime-local" required /></label></div><div className="two"><label>Costo total COP<input name="cost" type="number" inputMode="numeric" min="1" max="2147483647" step="1" required defaultValue="180000" /></label><label>Cambios<select name="sub_limit" aria-label="Cambios"><option value="2">2 cambios</option><option value="3">3 cambios</option><option value="4">4 cambios</option></select></label></div><p className="muted">14 titulares · 60 minutos · Un único enlace de registro para todos.</p><button disabled={busy}>{busy ? 'Creando partido…' : 'Crear partido'}<Icon name="arrow" /></button></form><Notice>{notice}</Notice></Card></div>
      <div className="session-actions"><Button onClick={async () => { try { const result = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"logout":true}' }); if (!result.ok) throw new Error('No se pudo cerrar la sesión. Reintenta.'); await load(); } catch { setAuthNotice('No se pudo cerrar la sesión. Reintenta cuando tengas conexión.'); } }}>Cerrar sesión</Button><Notice>{authNotice}</Notice></div>
    </>}
  </>;
}

export function Invite() {
  const [done, setDone] = useState(false);
  const { run, busy, notice, setNotice } = useActions(null, async () => {});
  return <Card title="Tu acceso personal"><p>Activa este navegador para confirmar en un toque. No necesitas cuenta ni contraseña. No compartas esta invitación.</p>{done ? <Notice>Acceso activado. Vuelve al enlace común del partido en WhatsApp.</Notice> : <button disabled={busy} onClick={async () => {
    const invitation = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!invitation) { setNotice('Falta la invitación en el enlace. Solicita un enlace personal al organizador.'); return; }
    const result = await run('redeem', { invitation });
    if (result) { setDone(true); window.history.replaceState(null, '', '/invite'); }
  }}>Activar en este navegador</button>}<Notice>{notice}</Notice><p className="muted">Si cambias de navegador o pierdes el acceso, pide una invitación nueva al organizador.</p></Card>;
}

type PendingMove = { key: string; registration_id: string; expected_version: number; exchange_registration_id?: string | null };
// Mantén el formato original de los ascensos que ya estén pendientes en esta pestaña.
const promotionSlot = (mid: string, scope: string) => `pending-promotion:${mid}:${scope}`;
function readPendingMove(mid: string, scope: string): PendingMove | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(promotionSlot(mid, scope)) ?? 'null');
    const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    if (value && typeof value.key === 'string' && uuid.test(value.key) &&
        typeof value.registration_id === 'string' && uuid.test(value.registration_id) &&
        Number.isInteger(value.expected_version) && value.expected_version >= 0 && value.expected_version <= 2147483647) {
      const { key, registration_id, expected_version, exchange_registration_id } = value;
      const move = { key, registration_id, expected_version };
      if (exchange_registration_id === undefined) return move;
      if (exchange_registration_id === null || typeof exchange_registration_id === 'string' && uuid.test(exchange_registration_id)) {
        return { ...move, exchange_registration_id };
      }
    }
  } catch { /* La lectura de la convocatoria no depende del almacenamiento. */ }
  return null;
}

export function MatchScreen({ id }: { id: string }) {
  const confirm = useConfirm();
  const [view, setView] = useState<MatchView | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('lista');
  const sectionVisits = useRef(0);
  const [base, setBase] = useState('');
  const content = useRef<HTMLDivElement>(null);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  const [promotionBusy, setPromotionBusy] = useState(false);
  const [promotionFeedback, setPromotionFeedback] = useState<{ scope: string; key: string; text: string } | null>(null);
  const currentScope = useRef<string | undefined>(undefined);
  const promotionRunning = useRef(false);
  const promotionStatus = useRef<HTMLDivElement>(null);
  const readSequence = useRef(0);
  const lastRead = useRef(0);
  const mounted = useRef(false);
  const load = useCallback(async (ownsMove: () => boolean = () => true) => {
    const sequence = ++readSequence.current;
    try {
      const latest: MatchView = await request('view', id);
      if (mounted.current && ownsMove() && sequence > lastRead.current) {
        lastRead.current = sequence;
        const scope = latest.organizer ? latest.promotion_scope : undefined;
        currentScope.current = scope;
        setPendingMove(scope ? readPendingMove(id, scope) : null);
        setBase(window.location.origin);
        setView(latest);
        setLoadError('');
      }
      return latest;
    } catch (e) {
      if (mounted.current && ownsMove() && sequence > lastRead.current) { lastRead.current = sequence; setLoadError(e instanceof Error ? e.message : 'Sin conexión'); }
      throw e;
    }
  }, [id]);
  useEffect(() => {
    mounted.current = true;
    let firstRead = true;
    void Promise.resolve().then(async () => { if (firstRead) await load(); }).catch(() => {});
    return () => { firstRead = false; mounted.current = false; };
  }, [load]);
  // Consultar periódicamente materializa el candado con reloj de PostgreSQL, sin cron.
  useEffect(() => { const t = setInterval(() => { void load().catch(() => {}); }, 30000); return () => clearInterval(t); }, [load]);
  const { run, busy: actionBusy, notice } = useActions(id, async () => { await load(); });
  const busy = actionBusy || promotionBusy;
  async function submitMove(operation: PendingMove, scope: string, name: string | undefined) {
    if (!mounted.current || promotionRunning.current || currentScope.current !== scope) return;
    const restoreListFocus = tab === 'lista';
    const submittingVisit = sectionVisits.current;
    const { key, ...args } = operation;
    const slot = promotionSlot(id, scope);
    const isDemotion = args.exchange_registration_id !== undefined;
    const action = isDemotion ? 'demote_confirmed_starter' : 'promote_confirmed_sub';
    const label = !isDemotion ? 'Ascenso' : args.exchange_registration_id ? 'Intercambio' : 'Paso a cambio';
    const storedKey = () => readPendingMove(id, scope)?.key;
    const isCurrent = () => mounted.current && currentScope.current === scope;
    const ownsMove = () => isCurrent() && storedKey() === key;
    const existing = storedKey();
    if (existing && existing !== key) return;
    const tell = (text: string) => setPromotionFeedback({ scope, key, text });
    let focus = false;
    function finish() {
      // La respuesta de otra instancia (o de una operación anterior) no posee este slot.
      if (!ownsMove()) return false;
      try { sessionStorage.removeItem(slot); } catch { /* Si el navegador impide borrar, otro replay sigue siendo seguro. */ }
      setPendingMove(previous => previous?.key === key ? null : previous);
      focus = true;
      return true;
    }
    try {
      // Escribe antes del envío: una recarga puede ocurrir con la solicitud aún en curso.
      sessionStorage.setItem(slot, JSON.stringify(operation));
    } catch {
      tell('No se pudo guardar el reintento en esta pestaña. No se envió el cambio.');
      return;
    }
    promotionRunning.current = true;
    setPendingMove(operation);
    setPromotionBusy(true);
    tell('Guardando el cambio en la lista oficial…');
    try {
      const receipt = await request(action, id, { ...args, scope }, key);
      if (!ownsMove()) return;
      if (receipt?.registration_id !== args.registration_id || receipt.exchange_registration_id !== args.exchange_registration_id ||
          !Number.isInteger(receipt.version)) throw new Error();
      const latest = await load(ownsMove);
      if (!latest.organizer || latest.promotion_scope !== scope || (latest.publication?.version ?? 0) < receipt.version) throw new Error();
      if (finish()) tell(`${label}${name ? ` de ${name}` : ''}${isDemotion ? '' : ' a titular'} confirmado en la versión ${receipt.version}.`);
    } catch (e) {
      if (!ownsMove()) return;
      if (e instanceof PromotionRejected) {
        const refreshed = await load(ownsMove).then(() => true, () => false);
        if (finish()) tell(`No se aplicó el cambio. ${e.message} ${refreshed ? 'Revisa la lista antes de elegir y confirmar de nuevo.' : 'Usa Actualizar antes de elegir de nuevo.'}`);
      } else if (e instanceof PromotionSessionChanged) {
        // No borres la operación de la sesión anterior ni la expongas a la sesión nueva.
        currentScope.current = undefined;
        setPendingMove(previous => previous?.key === key ? null : previous);
        setView(previous => previous && { ...previous, promotion_scope: undefined, promotion: undefined, demotion: undefined });
        await load(() => storedKey() === key).catch(() => {});
      } else {
        tell(`No se pudo verificar el ${label.toLowerCase()}${name ? ` de ${name}` : ''}. Reintenta la confirmación sin cambiar la elección.`);
        focus = true;
      }
    } finally {
      promotionRunning.current = false;
      if (mounted.current) setPromotionBusy(false);
      if (focus && restoreListFocus) requestAnimationFrame(() => {
        const pendingKey = storedKey();
        if (sectionVisits.current === submittingVisit && isCurrent() && (!pendingKey || pendingKey === key)) promotionStatus.current?.focus();
      });
    }
  }
  if (!view) return loadError ? <Card title="No pudimos abrir el partido"><Notice>{loadError}</Notice><Button onClick={() => { void load().catch(() => {}); }}>Reintentar</Button></Card> : <div className="skeleton-card" role="status" aria-label="Cargando convocatoria"><span /><span /><span /></div>;
  const { match: m, registrations: rs } = view;
  const scope = view.organizer ? view.promotion_scope : undefined;
  const promotionNotice = scope && (promotionFeedback?.scope === scope && (!pendingMove || pendingMove.key === promotionFeedback.key)
    ? promotionFeedback.text : pendingMove && 'Quedó un movimiento de la lista oficial por verificar. Reintenta la confirmación sin cambiar la elección.');
  const confirmed = rs.filter(r => ['STARTER', 'SUB'].includes(r.role));
  const pending = view.charges?.filter(c => !c.payment_id).length ?? 0;
  const requests = view.requests?.filter(r => r.status === 'PENDING').length ?? 0;
  const tabs: [string, string, IconName][] = [['lista', 'Convocatoria', 'users'], ['juego', 'Juego', 'play'], ['cobros', 'Efectivo', 'cash'], ['padron', 'Padrón', 'book'], ['mensajes', 'WhatsApp', 'chat']];
  function navigate(section: string) {
    sectionVisits.current++;
    setTab(section);
    requestAnimationFrame(() => { content.current?.scrollIntoView({ block: 'start' }); content.current?.focus({ preventScroll: true }); });
  }
  return <>
    <div className="match-workspace">
    <div className="match-top"><Link href="/" className="back-link"><Icon name="arrow" className="back-arrow" />{view.organizer ? 'Mis partidos' : 'Inicio'}</Link><div className="match-title-row"><div><span className={`status-badge status-badge--${m.status.toLowerCase()}`}>{statusLabel[m.status]}{m.version ? ` · v${m.version}` : ''}</span><h1>{m.title}</h1></div><DateBadge date={m.starts_at} /></div><div className="match-meta"><p><Icon name="clock" />{bogota(m.starts_at)}</p><p><Icon name="pin" />{m.location}</p></div><p className="lock-caption"><Icon name="lock" />Cierra la convocatoria: {bogota(m.locks_at)} · Bogotá</p></div>
    <div className="stats"><div><strong>{rs.filter(r => r.role === 'STARTER').length}/{m.starter_limit}</strong><span>Titulares</span></div><div><strong>{rs.filter(r => r.role === 'SUB').length}/{m.sub_limit}</strong><span>Cambios</span></div><div><strong>{rs.filter(r => r.role === 'WAIT').length}</strong><span>En espera</span></div></div>
    <Notice>{busy ? 'Guardando… Espera la confirmación del servidor.' : loadError ? `Sin conexión o lectura fallida: ${loadError}. Los datos mostrados pueden estar desactualizados.` : notice}</Notice>
    <div className="toolbar match-tools"><Button disabled={busy} onClick={() => { void load().catch(() => {}); }}><Icon name="refresh" />Actualizar</Button>{view.organizer && m.status === 'ABIERTO' && <Button disabled={busy} onClick={async () => { if (await confirm('¿Cerrar la convocatoria y publicar la lista oficial? Después del cierre, solo los organizadores podrán aprobar reemplazos.')) void run('close'); }}><Icon name="lock" />Cerrar convocatoria ahora</Button>}</div>
    {view.organizer && <nav className="tabs" aria-label="Secciones del partido">{tabs.map(([key, label, icon]) => <button key={key} aria-label={label} aria-pressed={tab === key} onClick={() => navigate(key)}><span className="nav-icon"><Icon name={icon} />{((key === 'lista' && requests > 0) || (key === 'cobros' && pending > 0)) && <span className="nav-badge" aria-hidden="true">{key === 'lista' ? requests : pending}</span>}</span><span className={key === 'lista' ? 'nav-label-long' : ''}>{label}</span>{key === 'lista' && <span className="nav-label-mobile" aria-hidden="true">Lista</span>}</button>)}</nav>}
     <div ref={content} className="section-content" tabIndex={-1}>
     {promotionNotice && <div className="promotion-status" ref={promotionStatus} tabIndex={-1} role="group" aria-label="Estado del movimiento de la lista oficial">
       <Notice>{promotionNotice}</Notice>
        {scope && pendingMove && <Button disabled={busy} onClick={() => { void submitMove(pendingMove, scope, rs.find(r => r.id === pendingMove.registration_id)?.name); }}>Reintentar confirmación</Button>}
     </div>}
    {view.organizer && tab === 'lista' && <div className="next-step"><div><strong>{m.status === 'ABIERTO' ? 'Que nadie se quede sin enterarse.' : m.status === 'CERRADO_CANDADO' ? 'Lista cerrada. A preparar el arranque.' : m.status === 'FINALIZADO' ? 'El partido terminó. Las cuentas siguen.' : m.game_reviewed ? 'Registro revisado. Vamos con las cuentas.' : 'Concéntrate en el juego.'}</strong><p>{m.status === 'ABIERTO' ? `${requests ? `${requests} solicitudes por revisar. ` : ''}Comparte el enlace y confirma a tu equipo.` : m.status === 'CERRADO_CANDADO' ? 'Marca quién llegó y quién empieza en cancha.' : m.status === 'FINALIZADO' ? `${pending} pagos pendientes. Puedes cobrarlos aquí.` : m.game_reviewed ? 'Revisa el reparto antes de fijar los cargos.' : 'Registra cada cambio. Los minutos se calculan por ti.'}</p></div><button type="button" onClick={() => navigate(m.status === 'ABIERTO' ? 'mensajes' : m.status === 'CERRADO_CANDADO' || !m.game_reviewed && m.status !== 'FINALIZADO' ? 'juego' : 'cobros')}>{m.status === 'ABIERTO' ? 'Compartir' : m.status === 'CERRADO_CANDADO' ? 'Asistencia' : m.status === 'FINALIZADO' || m.game_reviewed ? 'Ver cobros' : 'Ir al juego'}<Icon name="arrow" /></button></div>}
    {!view.organizer && <RegistrationPanel view={view} run={run} busy={busy} />}
    {(!view.organizer || tab === 'lista') && <>
        <Participants view={view} run={run} busy={busy} movementDisabled={!scope || !!pendingMove || !!loadError} promote={async r => {
          if (scope && await confirm(`¿Pasar a ${r.name} de cambio a titular? Se publicará una nueva versión de la lista oficial sin mover a nadie más.`)) {
            void submitMove({ registration_id: r.id, expected_version: m.version, key: crypto.randomUUID() }, scope, r.name);
          }
        }} demote={async (r, position, incoming) => {
          const description = incoming ? `${r.name} pasará a cambio C${position} y ${incoming.name} pasará a titular.`
            : `${r.name} pasará a cambio C${position}. Nadie subirá a titular ni saldrá de la espera.`;
          if (scope && await confirm(`${description} Se publicará una nueva versión de la lista oficial.`)) {
            await submitMove({
              key: crypto.randomUUID(), registration_id: r.id, expected_version: m.version, exchange_registration_id: incoming?.id ?? null
            }, scope, r.name);
          }
        }} />
      {view.organizer && <>
        <Card title="Inscribir desde el padrón"><form onSubmit={e => { void run('register', fields(e)); }}><PlayerSelect name="player_id" players={(view.players ?? []).map(p => ({ player_id: p.id, name: p.name }))} label="Jugador" /><Preference /><button disabled={busy || m.status !== 'ABIERTO'}>Confirmar por el jugador</button></form></Card>
        {m.status === 'ABIERTO' && <Card title="Cupos de cambios"><form key={m.sub_limit} onSubmit={e => { const data = fields(e); void run('set_sub_limit', { sub_limit: Number(data.sub_limit) }); }}><label>Cantidad de cambios<select name="sub_limit" aria-label="Cantidad de cambios" defaultValue={m.sub_limit}><option value="2">2 cambios</option><option value="3">3 cambios</option><option value="4">4 cambios</option></select></label><p className="muted">Puedes habilitar hasta C4 mientras la convocatoria siga abierta. Aumentar cupos promueve a las siguientes personas elegibles.</p><button disabled={busy}>Actualizar cambios</button></form></Card>}
        <Card title="Solicitudes de inscripción">{view.requests?.filter(r => r.status === 'PENDING').map(r => <form className="request" key={r.id} onSubmit={e => { void run('approve', { ...fields(e), request_id: r.id }); }}><h3>{r.name} · {r.preference === 'SUB_ONLY' ? 'Solo cambio' : 'Titular o cambio'}</h3>{(r.inviter_player_id || r.inviter_request_id) && <p className="muted">Viene con: {view.players?.find(p => p.id === r.inviter_player_id)?.name ?? view.requests?.find(p => p.id === r.inviter_request_id)?.name}</p>}<PlayerSelect optional name="player_id" defaultValue={r.requested_player_id ?? ''} players={(view.players ?? []).map(p => ({ player_id: p.id, name: p.name }))} label="¿Ya existe? Reutiliza su ficha" /><div className="toolbar"><button disabled={busy || !['ABIERTO', 'CERRADO_CANDADO'].includes(m.status)}>Aprobar</button><Button disabled={busy} danger onClick={() => { void run('reject', { request_id: r.id }); }}>Rechazar</Button></div></form>)}{!view.requests?.some(r => r.status === 'PENDING') && <p>Sin solicitudes pendientes.</p>}<p className="muted">Cada persona ocupa su propio cupo al aprobarse. Después del cierre, aprobar solo la deja en espera; confirma el reemplazo explícitamente abajo.</p></Card>
        {m.status === 'CERRADO_CANDADO' && <Card title="Reemplazos oficiales"><form onSubmit={e => { void run('replace', fields(e)); }}><PlayerSelect name="out_player" players={confirmed} label="Dar de baja a" /><PlayerSelect name="in_player" players={rs.filter(r => r.role === 'WAIT')} label="Reemplazar con" /><button disabled={busy}>Aprobar y publicar nueva versión</button></form><hr /><form onSubmit={e => { void run('fill', fields(e)); }}><PlayerSelect name="player_id" players={rs.filter(r => r.role === 'WAIT')} label="Cubrir una vacante ya disponible" /><label>Rol<select name="role"><option value="STARTER">Titular</option><option value="SUB">Cambio</option></select></label><button disabled={busy}>Confirmar vacante y versionar</button></form></Card>}
      </>}
    </>}
    {view.organizer && tab === 'juego' && <Game view={view} run={run} busy={busy} />}
    {view.organizer && tab === 'cobros' && <Cash view={view} run={run} busy={busy} />}
    {view.organizer && tab === 'padron' && <Roster view={view} run={run} busy={busy} base={base} />}
    {view.organizer && tab === 'mensajes' && <><Messages view={view} base={base} /><Card title="Auditoría">{view.audit?.slice(0, 100).map(a => <details key={a.id}><summary>{bogota(a.created_at)} · {a.action}</summary><small>{a.actor}</small><pre>{JSON.stringify(a.detail, null, 2)}</pre></details>)}</Card></>}
    </div></div>
  </>;
}
function Preference({ name = 'preference', label = 'Prefiero' }: { name?: string; label?: string }) {
  const id = useId();
  return <div><label htmlFor={id}>{label}</label><select id={id} name={name}><option value="ANY">Acepto titular o cambio</option><option value="SUB_ONLY">Exclusivamente cambio</option></select></div>;
}
type Controls = { view: MatchView; run: (action: string, args?: Args) => Promise<unknown>; busy: boolean };

function RegistrationPanel({ view, run, busy }: Controls) {
  const confirm = useConfirm();
  const [bringGuest, setBringGuest] = useState(false);
  const [sent, setSent] = useState<{ ownPending: boolean; guestPending: boolean } | null>(null);
  const [selfPlayer, setSelfPlayer] = useState<{ id: string | null; name: string }>({ id: null, name: '' });
  const [guestPlayer, setGuestPlayer] = useState<{ id: string | null; name: string }>({ id: null, name: '' });
  const me = view.registrations.find(r => r.player_id === view.me);
  const registered = !!me && me.role !== 'CANCELLED';
  const canApply = ['ABIERTO', 'CERRADO_CANDADO'].includes(view.match.status);
  const immediate = !!view.me && view.match.status === 'ABIERTO';
  return <Card title="Tu inscripción">
    {me && <p className="pill">{me.name} · {roleName(me.role, me.sub_position)}</p>}
    {registered && <p>{me.role === 'WAIT' ? 'Estás en espera; todavía no tienes cupo confirmado.' : 'Ya estás en la lista. Nos vemos en la cancha.'}</p>}
    {!canApply ? <p>El registro está cerrado. Para cualquier cambio, contacta al organizador.</p> : sent?.ownPending ? <EmptyState title="Solicitud enviada, pendiente de aprobación">Tu solicitud{sent.guestPending ? ' y la de tu invitado están pendientes' : ' está pendiente'} de revisión. Todavía no hay cupos confirmados.</EmptyState> : <>
      {view.match.status === 'CERRADO_CANDADO' && <p className="warning">La convocatoria ya cerró. Las nuevas solicitudes solo pueden entrar como reemplazos aprobados por el organizador.</p>}
      {sent?.guestPending ? <p className="warning">La solicitud de tu invitado está pendiente de aprobación y no reserva cupo.</p> : <form onSubmit={async e => {
        const data = fields(e);
        const result = await run('join', {
          ...(!view.me ? { name: selfPlayer.name.trim(), ...(selfPlayer.id ? { requested_player_id: selfPlayer.id } : {}) } : {}),
          preference: data.preference ?? 'ANY', bring_guest: bringGuest,
          ...(bringGuest ? { guest_name: guestPlayer.name.trim(), ...(guestPlayer.id ? { guest_requested_player_id: guestPlayer.id } : {}) } : {})
        });
        if (result && typeof result === 'object' && 'self_status' in result) {
          setSent({ ownPending: result.self_status === 'PENDING', guestPending: 'guest_request_id' in result && !!result.guest_request_id });
          setBringGuest(false);
          setSelfPlayer({ id: null, name: '' });
          setGuestPlayer({ id: null, name: '' });
        }
      }}>
        {!registered && <>{!view.me && <PlayerAutocomplete matchId={view.match.id} name="name" label="Tu nombre y apellido"
          placeholder="Busca tu nombre o escribe uno nuevo" autoComplete="name" disabled={busy} value={selfPlayer} onChange={setSelfPlayer} />}<Preference />{!immediate && <p className="muted">No necesitas cuenta. El organizador revisará tu inscripción antes de confirmar un cupo.</p>}</>}
        <label className="check guest-toggle"><input type="checkbox" checked={bringGuest} onChange={e => { setBringGuest(e.target.checked); if (!e.target.checked) setGuestPlayer({ id: null, name: '' }); }} disabled={busy} />Voy a llevar un invitado</label>
        {bringGuest && <fieldset className="guest-fields"><legend>Datos de tu invitado</legend><PlayerAutocomplete matchId={view.match.id} name="guest_name" label="Nombre y apellido de tu invitado"
          placeholder="Busca su nombre o escribe uno nuevo" autoComplete="off" disabled={busy} value={guestPlayer} onChange={setGuestPlayer} /><p className="pill">Los invitados van exclusivamente de cambio.</p><p className="muted">Su solicitud requiere aprobación. Si no hay cupo de cambio, quedará en espera aunque haya puestos de titular libres.</p></fieldset>}
        {(!registered || bringGuest) && <button disabled={busy}>{busy ? 'Enviando…' : registered ? 'Enviar solicitud de mi invitado' : immediate ? 'Confirmar mi participación' : 'Solicitar inscripción'}<Icon name="arrow" /></button>}
      </form>}
      {!view.me && <details className="helper-details"><summary>Ya tengo una invitación personal</summary><p>Ábrela para activar este navegador y vuelve al mismo enlace del partido. Así podrás confirmar en un toque.</p></details>}
    </>}
    {registered && view.match.status === 'ABIERTO' && <Button danger disabled={busy} onClick={async () => { if (await confirm('¿Dar de baja tu inscripción? No hay penalización y tu cupo quedará disponible.')) { const result = await run('cancel'); if (result) setSent(null); } }}>Dar de baja</Button>}
    {registered && view.match.status === 'CERRADO_CANDADO' && <p className="muted">Para dar de baja tu inscripción, contacta al organizador. No hay penalización.</p>}
  </Card>;
}

type PlayerSuggestion = { id: string; name: string };
function PlayerAutocomplete({ matchId, name, label, placeholder, autoComplete, disabled, value, onChange }: {
  matchId: string; name: string; label: string; placeholder: string; autoComplete: string; disabled: boolean;
  value: { id: string | null; name: string }; onChange: (next: { id: string | null; name: string }) => void;
}) {
  const inputId = useId();
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const [options, setOptions] = useState<PlayerSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    const q = value.name.trim();
    if (value.id || q.length < 2 || disabled) return;
    const id = ++seq.current;
    const timer = setTimeout(() => {
      void request('search_players', matchId, { query: q }).then(
        rows => {
          if (seq.current !== id || !Array.isArray(rows)) return;
          setOptions(rows as PlayerSuggestion[]);
          setOpen(rows.length > 0);
          setActive(-1);
        },
        () => { if (seq.current === id) { setOptions([]); setOpen(false); } }
      );
    }, 220);
    return () => clearTimeout(timer);
  }, [matchId, value.id, value.name, disabled]);

  function pick(option: PlayerSuggestion) {
    onChange({ id: option.id, name: option.name });
    setOptions([]); setOpen(false); setActive(-1);
  }
  const showList = open && !value.id && !disabled && value.name.trim().length >= 2 && options.length > 0;

  return <div className="autocomplete-wrap" ref={wrapRef}>
    <label htmlFor={inputId}>{label}</label>
    <input id={inputId} name={name} required minLength={2} maxLength={60} pattern="[^+0-9]+"
      placeholder={placeholder} autoComplete={autoComplete} disabled={disabled}
      value={value.name} role="combobox" aria-autocomplete="list" aria-expanded={showList} aria-controls={showList ? listId : undefined}
      aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
      onChange={e => {
        const next = e.target.value;
        if (next.trim().length < 2) { setOptions([]); setOpen(false); setActive(-1); }
        onChange({ id: null, name: next });
      }}
      onFocus={() => { if (options.length > 0 && !value.id && value.name.trim().length >= 2) setOpen(true); }}
      onKeyDown={e => {
        if (!showList) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % options.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i <= 0 ? options.length - 1 : i - 1)); }
        else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(options[active]); }
        else if (e.key === 'Escape') { setOpen(false); setActive(-1); }
      }} />
    {showList && <ul id={listId} role="listbox" aria-label={`Sugerencias para ${label}`} className="autocomplete-list">
      {options.map((option, index) => <li key={option.id} id={`${listId}-${index}`} role="option" aria-selected={active === index}>
        <button type="button" className={`autocomplete-option${active === index ? ' is-active' : ''}`}
          onMouseDown={e => e.preventDefault()} onClick={() => pick(option)}>
          <span>{option.name}</span><small>Ficha en padrón</small>
        </button>
      </li>)}
    </ul>}
    {value.id && <small className="autocomplete-hint">Ficha existente seleccionada · quedará pendiente de aprobación. <button type="button" className="autocomplete-clear" disabled={disabled} onClick={() => onChange({ id: null, name: '' })}>Cambiar</button></small>}
  </div>;
}

const normalizeName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
function Search({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) {
  const id = useId();
  return <div className="search-field"><label className="sr-only" htmlFor={id}>{label}</label><Icon name="search" /><input id={id} type="search" placeholder={label} value={value} onChange={e => onChange(e.target.value)} autoComplete="off" /></div>;
}
function Participants({ view, run, busy, movementDisabled, promote, demote }: Controls & {
  movementDisabled: boolean;
  promote: (r: Registration) => Promise<void>;
  demote: (r: Registration, position: number, incoming?: Registration) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [exchange, setExchange] = useState<{ id: string; version: number; opener: HTMLButtonElement } | null>(null);
  const rs = view.registrations.filter(r => normalizeName(r.name).includes(normalizeName(search)));
  const options = view.promotion;
  const demotion = view.demotion;
  const showMovement = view.organizer && view.match.status === 'CERRADO_CANDADO';
  const candidates = (demotion?.candidates ?? []).flatMap(id => {
    const r = view.registrations.find(r => r.id === id);
    return r?.sub_position ? [r] : [];
  });
  return <Card title="Lista de participantes"><p className="muted">Por orden de confirmación. La espera no es un cupo confirmado.</p>
    {showMovement && <><p className="muted">{!options ? 'No se pudo verificar el cupo de titular. Actualiza la lista.' : options.blocked ?? 'Hay cupo de titular. Puedes elegir un cambio confirmado que acepte jugar de titular.'}</p>
      <p className="muted">{!demotion ? 'No se pudo verificar el cupo de cambio. Actualiza la lista.' : demotion.blocked ??
        (demotion.free_position ? `C${demotion.free_position} es el primer cambio libre. Pasar a alguien a cambio no mueve la espera.` : 'Los cambios están llenos. Para pasar a un titular a cambio, elige quién ocupará su lugar.')}</p></>}
    {view.registrations.length > 6 && <Search label="Buscar participante" value={search} onChange={setSearch} />}
    {!view.registrations.length ? <EmptyState title="El equipo se está armando">Comparte la convocatoria o inscribe a alguien del padrón para empezar.</EmptyState> : !rs.length ? <EmptyState title="No encontramos ese nombre">Prueba con otro nombre o borra la búsqueda.</EmptyState> : ['STARTER', 'SUB', 'WAIT', 'CANCELLED'].map(role => {
      const group = rs.filter(r => r.role === role);
      return group.length > 0 && <div className={`roster-group roster-group--${role.toLowerCase()}`} key={role}><h3>{roleName(role)}<span className="count-badge">{group.length}</span></h3>{group.map(r => {
        const promotionBlock = showMovement && r.role === 'SUB' ? options?.candidates[r.id] : undefined;
        const demotionBlock = showMovement && r.role === 'STARTER' ? demotion?.starter_blocks?.[r.id] : undefined;
        const reason = promotionBlock ?? demotionBlock;
        const canDemote = showMovement && r.role === 'STARTER' && demotion?.blocked === null && !demotionBlock;
        return <Fragment key={r.id}><div className="row participant-row"><Avatar name={r.name} /><div className="row-main"><strong>{r.name}</strong><small>{roleName(r.role, r.sub_position)}{r.preference === 'SUB_ONLY' ? ' · Solo cambio' : ''}</small>
          {reason && <small className="promotion-reason">{reason}</small>}
        </div>
          {view.organizer && r.role !== 'CANCELLED' && ['ABIERTO', 'CERRADO_CANDADO'].includes(view.match.status) && <div className="participant-actions">
            {promotionBlock === null && options?.blocked === null && <button className="secondary" type="button" aria-label={`Pasar a titular: ${r.name}`} disabled={busy || movementDisabled} onClick={() => { void promote(r); }}>Pasar a titular</button>}
            {canDemote && <button className="secondary" type="button" aria-label={`Pasar a cambio: ${r.name}`} disabled={busy || movementDisabled}
              aria-expanded={demotion.free_position === null ? exchange?.id === r.id && exchange.version === view.match.version : undefined}
              onClick={e => {
                if (demotion.free_position !== null) void demote(r, demotion.free_position);
                else setExchange({ id: r.id, version: view.match.version, opener: e.currentTarget });
              }}>Pasar a cambio</button>}
            <Button disabled={busy} danger onClick={async () => { if (await confirm(`¿Registrar la baja de ${r.name}? No hay penalización.`)) void run('cancel', { player_id: r.player_id }); }}>Baja</Button>
          </div>}
        </div>
        {canDemote && demotion.free_position === null && exchange?.id === r.id && exchange.version === view.match.version &&
          <ExchangeChoice key={exchange.version} person={r} candidates={candidates} disabled={busy || movementDisabled}
            cancel={() => { setExchange(null); exchange.opener.focus(); }}
            choose={incoming => { if (incoming.sub_position) void demote(r, incoming.sub_position, incoming); }} />}
        </Fragment>;
      })}</div>;
    })}
  </Card>;
}
function ExchangeChoice({ person, candidates, disabled, cancel, choose }: {
  person: Registration; candidates: Registration[]; disabled: boolean; cancel: () => void; choose: (incoming: Registration) => void;
}) {
  const [choice, setChoice] = useState('');
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => { select.current?.focus(); }, []);
  return <form className="request" onSubmit={e => {
    e.preventDefault();
    const incoming = candidates.find(r => r.id === choice);
    if (!disabled && incoming) choose(incoming);
  }}>
    <label>¿Quién pasa a titular en lugar de {person.name}?
      <select ref={select} required disabled={disabled} value={choice} onChange={e => setChoice(e.target.value)}>
        <option value="">Elige un cambio</option>
        {candidates.map(r => <option key={r.id} value={r.id}>C{r.sub_position} · {r.name}</option>)}
      </select>
    </label>
    <div className="toolbar"><Button onClick={cancel}>Cancelar elección</Button><button disabled={disabled || !choice}>Revisar intercambio</button></div>
  </form>;
}

function Game({ view, run, busy }: Controls) {
  const confirm = useConfirm();
  const { match: m, registrations: rs, attendance = [], events = [] } = view;
  const [now, setNow] = useState(() => Date.now());
  const [editing, setEditing] = useState<string>('');
  const [minute, setMinute] = useState<string>('');
  const [second, setSecond] = useState<string>('0');
  const [formVersion, setFormVersion] = useState(0);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (m.started_at) document.getElementById('game-entry')?.scrollIntoView({ block: 'start' }); }, [m.started_at, editing]);
  const elapsed = m.started_at ? Math.max(0, Math.min(3600, Math.floor((now - new Date(m.started_at).getTime()) / 1000))) : 0;
  const selected = events.find(e => e.id === editing);
  const name = (id: string) => rs.find(r => r.player_id === id)?.name ?? id;
  const confirmed = rs.filter(r => ['STARTER', 'SUB'].includes(r.role));
  const suggestedMinute = minute === '' ? Math.floor(elapsed / 60) : Number(minute);
  const onField = new Set(attendance.filter(a => a.present && a.initial).map(a => a.player_id));
  for (const event of events) {
    if (event.second <= suggestedMinute * 60 + Number(second)) { onField.delete(event.out_player); onField.add(event.in_player); }
  }
  const presentPlayers = confirmed.filter(r => attendance.some(a => a.player_id === r.player_id && a.present));
  const unreviewed = confirmed.filter(r => !attendance.some(a => a.player_id === r.player_id && a.present !== null)).length;
  function updateAttendance(r: Registration, data: Partial<Attendance>) {
    const current = attendance.find(a => a.player_id === r.player_id);
    void run('attendance', { player_id: r.player_id, present: current?.present ?? true, initial: current?.initial ?? false, ...data });
  }
  const attendancePanel = <section className="card attendance-card"><details open={!m.started_at}><summary className="attendance-summary"><span><h2>Asistencia y alineación inicial</h2><small>{presentPlayers.length} asistentes · {attendance.filter(a => a.initial).length} en el arranque{unreviewed ? ` · ${unreviewed} sin revisar` : ''}</small></span><span className="disclosure-arrow" aria-hidden="true" /></summary><p>Confirma quién llegó y quién arranca en cancha. No tiene que coincidir con la lista de titulares.</p>{confirmed.map(r => {
      const a = attendance.find(a => a.player_id === r.player_id);
      return <div className="attendance-row" key={r.id}><div className="person"><Avatar name={r.name} /><strong>{r.name}</strong>{a?.present == null && <span className="unreviewed-dot" aria-label="Sin revisar" />}</div><div className="attendance-controls"><div className="segmented"><Button pressed={a?.present === true} disabled={busy || m.charges_fixed} onClick={() => updateAttendance(r, { present: true })}><Icon name="check" />Asistió</Button><Button pressed={a?.present === false} disabled={busy || m.charges_fixed} onClick={() => updateAttendance(r, { present: false, initial: false })}>Ausente</Button></div><label className="check"><input type="checkbox" checked={a?.initial ?? false} disabled={busy || m.charges_fixed || a?.present !== true} onChange={e => updateAttendance(r, { initial: e.target.checked })} />Arrancó en cancha</label></div></div>;
    })}<button type="button" className="wide-action" disabled={busy || m.status !== 'CERRADO_CANDADO'} onClick={async () => { if (await confirm('¿Iniciar el cronómetro con esta alineación? Verifica que quienes arrancan estén marcados.')) void run('start'); }}><Icon name="play" />Iniciar partido</button></details></section>;
  return <>
    {!m.started_at && attendancePanel}
    {m.started_at && <Card title="Registro de cambios" className="game-entry" id="game-entry"><div className="clock-strip"><div className="clock" role="timer" aria-label="Tiempo de partido sugerido">{Math.floor(elapsed / 60).toString().padStart(2, '0')}<span>:</span>{(elapsed % 60).toString().padStart(2, '0')}<small>de 60:00 · minuto sugerido</small></div><span className="live-label">{m.status === 'FINALIZADO' ? 'Registro cerrado' : 'Reloj de partido'}</span><progress value={elapsed} max={3600} aria-label="Tiempo sugerido transcurrido" /></div><form key={`${editing}:${formVersion}`} onSubmit={async e => {
      const d = fields(e); setMinute(String(d.minute)); setSecond(String(d.second));
      const result = await run('event', { out_player: d.out_player, in_player: d.in_player, second: Number(d.minute) * 60 + Number(d.second), ...(editing ? { event_id: editing } : {}) });
      if (result) { setEditing(''); setMinute(''); setSecond('0'); setFormVersion(v => v + 1); }
    }}><div className="two time-inputs"><label>Minuto<input name="minute" type="number" inputMode="numeric" min="0" max="60" required value={minute === '' ? Math.floor(elapsed / 60) : minute} onChange={e => setMinute(e.target.value)} /></label><label>Segundo<input name="second" type="number" inputMode="numeric" min="0" max="59" required value={second} onChange={e => setSecond(e.target.value)} /></label></div><div className="toolbar minute-shortcuts"><Button disabled={busy} onClick={() => setMinute(String(Math.max(0, suggestedMinute - 1)))}>−1 min</Button><Button disabled={busy} onClick={() => { setMinute(String(Math.min(60, suggestedMinute + 1))); if (suggestedMinute >= 59) setSecond('0'); }}>+1 min</Button></div><div className="substitution-selects"><PlayerSelect name="out_player" players={selected ? presentPlayers : presentPlayers.filter(r => onField.has(r.player_id))} defaultValue={selected?.out_player} label="Sale" /><span className="swap-mark" aria-hidden="true"><Icon name="arrow" /></span><PlayerSelect name="in_player" players={selected ? presentPlayers : presentPlayers.filter(r => !onField.has(r.player_id))} defaultValue={selected?.in_player} label="Entra" /></div><p className="muted">Opciones según el minuto indicado. El servidor valida toda la secuencia.</p><button disabled={busy || m.status !== 'EN_CANCHA_COBRO'}><Icon name="plus" />{editing ? 'Guardar corrección' : 'Registrar sustitución'}</button>{editing && <Button onClick={() => { setEditing(''); setMinute(''); }}>Cancelar edición</Button>}</form>
      {!events.length && <p className="muted timeline-empty">Sin cambios registrados todavía. Cada entrada y salida cuenta.</p>}
      {events.map(e => <div className="row event-row" key={e.id}><div><strong className="event-time">{Math.floor(e.second / 60)}:{(e.second % 60).toString().padStart(2, '0')}</strong><small>Sale {name(e.out_player)} → entra {name(e.in_player)}</small></div><div className="event-actions"><Button disabled={busy || m.status !== 'EN_CANCHA_COBRO'} onClick={() => { setEditing(e.id); setMinute(String(Math.floor(e.second / 60))); setSecond(String(e.second % 60)); }}>Corregir</Button><Button danger disabled={busy || m.status !== 'EN_CANCHA_COBRO'} onClick={async () => { if (await confirm('¿Eliminar este evento? Se volverá a validar toda la secuencia de cambios.')) void run('delete_event', { event_id: e.id }); }}>Eliminar</Button></div></div>)}
    </Card>}
    {m.started_at && attendancePanel}
    <Card title="Revisión de minutos"><p className="warning">Los tramos proyectan hasta el minuto 60 para quienes siguen en cancha. Son provisionales hasta revisar. Una omisión no equivale a haber jugado 60 minutos.</p>{confirmed.map(r => {
      const s = view.minutes?.seconds[r.player_id]; const segments = view.minutes?.segments[r.player_id] ?? [];
      return <div className="row" key={r.id}><div><strong>{r.name}</strong><small>{segments.map(([a, b]) => `${a / 60}–${b / 60}`).join(', ') || 'Sin tramos registrados: revisar (puede ser 0)'}</small></div><strong>{s == null ? 'Sin registro' : `${(s / 60).toFixed(1)} min`}</strong></div>;
    })}<p>Revisa ausencias, alineación, omisiones y reingresos antes de confirmar. No se aplican descuentos en esta fase.</p><Button disabled={busy || m.status !== 'EN_CANCHA_COBRO'} onClick={async () => { if (await confirm('¿Terminó el juego de 60 minutos y revisaste la asistencia y las posibles omisiones? Los jugadores sin tramos NO se considerarán participantes de 60 minutos.')) void run('review'); }}>{m.game_reviewed ? '✓ Registro revisado (volver a confirmar)' : 'Confirmar revisión del registro'}</Button></Card>
  </>;
}

function Cash({ view, run, busy }: Controls) {
  const confirm = useConfirm();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const { match: m, charges = [], attendance = [], registrations: rs } = view;
  const ids = attendance.filter(a => a.present).map(a => a.player_id);
  const preview = splitCost(m.cost, ids);
  const collected = charges.filter(c => c.payment_id).reduce((s, c) => s + c.amount, 0);
  const name = (id: string) => rs.find(r => r.player_id === id)?.name ?? id;
  const pending = charges.filter(c => !c.payment_id).length;
  const visible = charges.filter(c => (filter === 'all' || (filter === 'pending' ? !c.payment_id : !!c.payment_id)) && normalizeName(name(c.player_id)).includes(normalizeName(search)));
  return <><section className="cash-overview"><div className="cash-heading"><h2>Caja · solo efectivo</h2><Icon name="cash" /></div><p>Costo de la cancha<strong>{money(m.cost)}</strong></p><div className="cash-metrics"><div><span>Recaudado</span><strong>{money(collected)}</strong></div><div><span>Faltante</span><strong>{money(m.cost - collected)}</strong></div></div><progress max={m.cost} value={collected} aria-label="Progreso del recaudo" /><small>{m.charges_fixed ? `${charges.length - pending} de ${charges.length} pagos recibidos · ${pending} pendientes` : `${ids.length} asistentes · reparto por fijar`}</small></section>
    {!m.charges_fixed ? <Card title="Revisar reparto antes de fijar">{!preview.length && <EmptyState title="Primero, confirma la asistencia">Ve a Juego y marca quién asistió. Las ausencias no generan cargos.</EmptyState>}{preview.map(p => <div className="row" key={p.id}><Avatar name={name(p.id)} /><span className="row-main">{name(p.id)}</span><strong>{money(p.amount)}</strong></div>)}<div className="split-total"><span>Total a repartir</span><strong>{money(preview.reduce((s, p) => s + p.amount, 0))}</strong></div><details className="helper-details"><summary>¿Cómo se reparte?</summary><p>Por igual entre asistentes. Los pesos sobrantes se asignan por UUID ascendente, de forma estable. Las bajas y ausencias no pagan.</p></details><p className="muted">Fijar cargos bloquea la asistencia para no alterar cuentas ya cobradas.{!m.game_reviewed ? ' Antes, revisa el registro en Juego.' : ''}</p><button type="button" disabled={busy || !m.game_reviewed} onClick={async () => { if (await confirm('¿Fijar este reparto? La asistencia y los cargos quedarán bloqueados. Revisa los importes antes de continuar.')) void run('fix_charges'); }}>Fijar cargos<Icon name="lock" /></button></Card> : <Card title="Checklist de pagos"><div className="filter-chips" aria-label="Filtrar pagos">{[['all', 'Todos'], ['pending', 'Pendientes'], ['paid', 'Pagados']].map(([key, label]) => <Button key={key} pressed={filter === key} onClick={() => setFilter(key)}>{label}<span className="count-badge" aria-hidden="true">{key === 'all' ? charges.length : key === 'pending' ? pending : charges.length - pending}</span></Button>)}</div><Search label="Buscar en cobros" value={search} onChange={setSearch} />{!visible.length && <EmptyState title={filter === 'pending' && !pending ? 'Las cuentas están al día' : 'No hay pagos con este filtro'}>{filter === 'pending' && !pending ? 'Todo el efectivo quedó registrado. Buen partido.' : 'Prueba con otro nombre o cambia el filtro.'}</EmptyState>}{visible.map(c => <div className={`row payment-row ${c.payment_id ? 'payment-row--paid' : ''}`} key={c.id}><Avatar name={name(c.player_id)} /><div className="row-main"><strong>{name(c.player_id)}</strong><span className="payment-amount">{money(c.amount)}</span><small>{c.payment_id ? 'Efectivo recibido' : 'Pendiente'}</small></div>{c.payment_id ? <Button danger disabled={busy} onClick={async () => { if (await confirm(`¿Revertir el pago de ${name(c.player_id)}? Volverá a figurar como pendiente y la corrección quedará auditada.`)) void run('reverse_payment', { payment_id: c.payment_id }); }}>Revertir</Button> : <button type="button" className="pay-button" disabled={busy} onClick={() => { void run('pay', { charge_id: c.id }); }}><Icon name="check" />Marcar pagado</button>}</div>)}</Card>}
    <Card title="Cerrar partido"><p>Finalizar no borra las deudas. Puedes recibir efectivo y corregir pagos después del cierre.</p><Button disabled={busy || !m.charges_fixed || !m.game_reviewed || m.status !== 'EN_CANCHA_COBRO'} onClick={async () => { if (await confirm(`¿Finalizar el partido? ${pending} saldos pendientes se conservarán y podrás cobrarlos después.`)) void run('finalize'); }}>{m.status === 'FINALIZADO' ? 'Partido finalizado' : 'Finalizar conservando saldos'}</Button></Card></>;
}

function Roster({ view, run, busy, base }: Controls & { base: string }) {
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [link, setLink] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const pendingTokens = useRef(new Map<string, string>());
  const roster = view.players?.filter(p => normalizeName(p.name).includes(normalizeName(search))) ?? [];
  return <><Card title="Padrón privado"><p className="muted">Solo organizadores. Busca antes de crear otra ficha de la misma persona.</p><Link className="participation-inline-link" href="/admin/participacion">Ver asistencia, frecuencia y grupos<Icon name="arrow" /></Link><Search label="Buscar en el padrón" value={search} onChange={setSearch} /><details className="helper-details add-player"><summary><Icon name="plus" />Añadir un jugador</summary><form onSubmit={e => { void run('player', fields(e)); }}><label>Nombre individual<input name="name" required minLength={2} maxLength={60} pattern="[^+0-9]+" placeholder="Nombre y apellido" /></label><button disabled={busy}>Añadir jugador</button></form></details>{!roster.length && <EmptyState title={search ? 'No encontramos ese nombre' : 'Tu padrón empieza aquí'}>{search ? 'Prueba con otro nombre o añade una ficha si todavía no existe.' : 'Añade un jugador para enviarle una invitación personal.'}</EmptyState>}{roster.map(p => <div className="row" key={p.id}><Avatar name={p.name} /><strong className="row-main">{p.name}</strong><Button disabled={busy} onClick={async () => {
    const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
    const token = pendingTokens.current.get(p.id) ?? Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    pendingTokens.current.set(p.id, token);
    const result = await run('invite', { player_id: p.id, token });
    if (result) { pendingTokens.current.delete(p.id); setLink(`${base}/invite#token=${token}`); }
  }}>Crear invitación</Button></div>)}</Card>
    {link && <Card title="Comparte solo con ese jugador"><textarea readOnly value={link} /><Button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopyNotice('Invitación copiada'); } catch { setCopyNotice('Selecciona el enlace y cópialo manualmente'); } }}>Copiar invitación</Button><Notice>{copyNotice}</Notice><p>Se muestra solo en esta pantalla. Si la pierdes, revócala y crea otra.</p></Card>}
    <Card title="Invitaciones y recuperación"><p>Revocar desactiva todos los navegadores de esa invitación. Para recuperar acceso, revoca la anterior y crea una nueva.</p>{view.invitations?.filter(i => !i.revoked_at).map(i => <div className="row" key={i.id}><span className="row-main">{view.players?.find(p => p.id === i.player_id)?.name}<small>{i.id.slice(0, 8)}</small></span><Button danger disabled={busy} onClick={async () => { if (await confirm('¿Revocar esta invitación? Se desactivarán todos los navegadores que la utilizaron.')) void run('revoke', { invitation_id: i.id }); }}>Revocar</Button></div>)}</Card></>;
}
function Messages({ view, base }: { view: MatchView; base: string }) {
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');
  const labels: Record<string, string> = { convocatoria: 'Convocatoria general', restantes: 'Convocatoria para completar cupos', candado: 'Listado oficial de cierre', pendientes: 'Pendientes de pago' };
  return <><div className="section-intro"><h2>Del partido al grupo.</h2><p>Dos mensajes para compartir en momentos distintos. Un único enlace de registro para todos.</p></div><Notice>{notice}</Notice>{Object.entries(whatsapp(view, base)).map(([key, value]) => <Card key={key} title={labels[key] ?? key}><textarea aria-label={labels[key] ?? key} readOnly value={value} rows={key === 'convocatoria' || key === 'restantes' ? 5 : 8} /><button type="button" className="wide-action" onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(key); setNotice('Texto copiado. Pégalo en WhatsApp.'); } catch { setNotice('No se pudo copiar. Selecciona el texto y cópialo manualmente.'); } }}><Icon name={copied === key ? 'check' : 'chat'} />{copied === key ? 'Copiado' : 'Copiar texto'}</button></Card>)}</>;
}
