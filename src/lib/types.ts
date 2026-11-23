export type Match = {
  id: string; title: string; location: string; starts_at: string; locks_at: string;
  duration_seconds: number; starter_limit: number; sub_limit: number; cost: number;
  status: 'ABIERTO' | 'CERRADO_CANDADO' | 'EN_CANCHA_COBRO' | 'FINALIZADO';
  version: number; started_at: string | null; game_reviewed: boolean; charges_fixed: boolean;
};
export type Registration = { id: string; player_id: string; name: string; role: 'STARTER' | 'SUB' | 'WAIT' | 'CANCELLED'; preference: 'ANY' | 'SUB_ONLY'; sub_position: number | null };
export type Player = { id: string; name: string; frequent: boolean };
export type GroupChange = {
  id: string; player_id: string; from_frequent: boolean; to_frequent: boolean;
  changed_at: string; author: string; reason: string; absence_streak: number;
  evidence_match_ids: string[]; name?: string; author_name?: string;
};
export type ParticipationPlayer = Player & {
  frequent_since: string | null; group_revision: number; rank: number;
  total_matches: number; attended_matches: number; attendance_percentage: number | null;
  consecutive_absences: number; needs_review: boolean; last_attended_at: string | null;
  last_match_id: string | null; absence_match_ids: string[]; last_group_change: GroupChange | null;
  recent_matches: { id: string; title: string; played_at: string; attended: boolean; reason: 'PRESENT' | 'CANCELLED' | 'NO_SIGNUP' | 'WAITING' | 'ABSENT' }[];
};
export type ParticipationReport = {
  players: ParticipationPlayer[]; review_count: number; frequent_count: number;
  root_count: number; reviewed_matches: number; group_changes: GroupChange[];
};
export type Attendance = { player_id: string; present: boolean | null; initial: boolean; reviewed: boolean };
export type GameEvent = { id: string; out_player: string; in_player: string; second: number; author: string };
export type Charge = { id: string; player_id: string; amount: number; payment_id: string | null; paid: number | null };
export type MatchView = {
  match: Match; registrations: Registration[]; me: string | null; organizer: boolean;
  publication: { version: number; created_at: string; roster: Registration[] } | null;
  promotion?: { blocked: string | null; candidates: Partial<Record<string, string | null>> };
  demotion?: { blocked: string | null; free_position: number | null; candidates: string[]; starter_blocks: Partial<Record<string, string>> };
  promotion_scope?: string;
  players?: Player[];
  invitations?: { id: string; player_id: string; revoked_at: string | null }[];
  requests?: { id: string; name: string; preference: string; status: string; requested_player_id?: string | null; inviter_player_id?: string | null; inviter_request_id?: string | null }[];
  attendance?: Attendance[]; events?: GameEvent[];
  minutes?: { seconds: Record<string, number>; segments: Record<string, [number, number][]> };
  charges?: Charge[];
  audit?: { id: number; actor: string; action: string; detail: Record<string, unknown>; created_at: string }[];
};
