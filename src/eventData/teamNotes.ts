/**
 * Team launch-ops notes — RSO handoffs, holds, reminders attached to a team.
 *
 * Notes live on `Team.notes` (rides the team doc JSON, so no migration) and are
 * mutated through the EventStore like any other team edit, syncing over the cue
 * bus + the durable state store. Shown as OPERATIONS NOTES with no author: event
 * workstations are shared, so people sign the text of the note themselves.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import type { Role, TeamNote } from './types';

const store = () => getEventStore();

function audit(action: string, detail?: string, actor = 'ops') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

export interface NoteAuthor {
  userId?: string;
  name: string;
  role?: Role;
}

/** Notes for a team, newest first. */
export function teamNotes(notes?: TeamNote[]): TeamNote[] {
  return [...(notes ?? [])].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
}

/** True if the team carries at least one RSO-authored note (drives the flag). */
export function hasRsoNote(notes?: TeamNote[]): boolean {
  return (notes ?? []).some((n) => n.authorRole === 'rso');
}

export const TeamNoteService = {
  add(teamId: string, text: string, author: NoteAuthor): TeamNote | null {
    const body = text.trim();
    if (!body) return null;
    const note: TeamNote = {
      id: `note-${newId()}`,
      text: body,
      authorUserId: author.userId,
      authorName: author.name || 'Ops',
      authorRole: author.role,
      at: nowISO(),
    };
    store().update((s) => {
      const t = s.teams.find((x) => x.id === teamId);
      if (!t) return;
      t.notes = [...(t.notes ?? []), note];
      t.updatedAt = nowISO();
    });
    audit('team.note.add', `${teamId}: ${body.slice(0, 80)}`, author.role ?? 'ops');
    return note;
  },

  edit(teamId: string, noteId: string, text: string): void {
    const body = text.trim();
    if (!body) return;
    store().update((s) => {
      const t = s.teams.find((x) => x.id === teamId);
      const n = t?.notes?.find((x) => x.id === noteId);
      if (!n) return;
      n.text = body;
      n.editedAt = nowISO();
      t!.updatedAt = nowISO();
    });
    audit('team.note.edit', teamId);
  },

  remove(teamId: string, noteId: string): void {
    store().update((s) => {
      const t = s.teams.find((x) => x.id === teamId);
      if (!t?.notes) return;
      t.notes = t.notes.filter((x) => x.id !== noteId);
      t.updatedAt = nowISO();
    });
    audit('team.note.remove', teamId);
  },
};
