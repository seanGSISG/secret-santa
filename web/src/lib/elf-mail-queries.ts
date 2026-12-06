import {
  ElfMail,
  type GuessBody,
  NoteToPersonAnswer,
  type NoteToPersonBody,
  NoteToSantaAnswer,
  type NoteToSantaBody,
  type ReadThreadBody,
  TheReveal,
} from "@secret-santa/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type } from "arktype";
import { ApiError, get, send } from "./api";

const Ok = type({ ok: "boolean" });

/** One of the two threads of a person: with their Secret Santa, or with their person. */
export type ThreadKey = ReadThreadBody["thread"];

/**
 * The Elf Mail of one exchange (`GET /api/exchanges/:id/mail`): both threads with their unread
 * counts. A 4xx answer (before the draw, not in the draw) is final, so it is not retried.
 */
export const elfMailQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "mail"],
    queryFn: () => get(`/exchanges/${exchangeId}/mail`, ElfMail),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status < 500) && failureCount < 2,
  });

/**
 * Reads the Elf Mail of an exchange when it is known and drawn, and reads it again every
 * `pollMs` while the tab is visible (TanStack Query pauses the interval in a hidden tab).
 */
export function useElfMail(exchangeId: string | undefined, pollMs: number) {
  return useQuery({
    ...elfMailQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
    refetchInterval: pollMs,
  });
}

/**
 * The Reveal of one ended exchange (`GET /api/exchanges/:id/the-reveal`): the Santa of the
 * person and both threads with names. A 4xx answer (not ended, not in the draw) is final, so it
 * is not retried. The answer never changes after the end, so it is read once.
 */
export function useTheReveal(exchangeId: string | undefined) {
  return useQuery({
    queryKey: ["exchanges", exchangeId ?? "", "the-reveal"],
    queryFn: () => get(`/exchanges/${exchangeId ?? ""}/the-reveal`, TheReveal),
    enabled: exchangeId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status < 500) && failureCount < 2,
  });
}

/**
 * Sends a note or a clue to the person of the Santa (`POST .../mail/to-person`) and adds the
 * saved note to the cache. A 409 (another person now, or the exchange ended) reads the mail again.
 */
export function useSendToPerson(exchangeId: string) {
  const queryClient = useQueryClient();
  const key = elfMailQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: (body: NoteToPersonBody) =>
      send("POST", `/exchanges/${exchangeId}/mail/to-person`, body, NoteToPersonAnswer),
    // A read of the threads that is on its way would overwrite the change below.
    onMutate: () => queryClient.cancelQueries({ queryKey: key }),
    // Only into the thread with the same person: a read may have brought a new pair meanwhile.
    onSuccess: ({ note }, body) => {
      queryClient.setQueryData(key, (mail) =>
        mail &&
        mail.person.person.memberId === body.personMemberId &&
        !mail.person.notes.some((one) => one.id === note.id)
          ? { ...mail, person: { ...mail.person, notes: [...mail.person.notes, note] } }
          : mail,
      );
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** Sends the answer of the person to their Secret Santa (`POST .../mail/to-santa`). */
export function useSendToSanta(exchangeId: string) {
  const queryClient = useQueryClient();
  const key = elfMailQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: (body: NoteToSantaBody) =>
      send("POST", `/exchanges/${exchangeId}/mail/to-santa`, body, NoteToSantaAnswer),
    // A read of the threads that is on its way would overwrite the change below.
    onMutate: () => queryClient.cancelQueries({ queryKey: key }),
    // Only into the thread that holds the answered note: a read may have brought a new Santa.
    onSuccess: ({ note }, body) => {
      queryClient.setQueryData(key, (mail) =>
        mail?.santa.notes.some((one) => one.id === body.replyTo) &&
        !mail.santa.notes.some((one) => one.id === note.id)
          ? { ...mail, santa: { ...mail.santa, notes: [...mail.santa.notes, note] } }
          : mail,
      );
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/**
 * Marks the notes of the other side in one thread as read (`POST .../mail/read`), up to `upTo`,
 * the newest note that the screen shows, and clears those unread marks in the cache, so the
 * badges drop at once. A note that came later stays unread.
 */
export function useMarkRead(exchangeId: string) {
  const queryClient = useQueryClient();
  const key = elfMailQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: (body: ReadThreadBody) =>
      send("POST", `/exchanges/${exchangeId}/mail/read`, body, Ok),
    // A read of the threads that is on its way would overwrite the change below.
    onMutate: () => queryClient.cancelQueries({ queryKey: key }),
    onSuccess: (_answer, { thread, upTo }) => {
      queryClient.setQueryData(key, (mail) => {
        if (!mail) return mail;
        const readUpTo = <N extends { id: string; unread: boolean }>(notes: readonly N[]) => {
          const end = notes.findIndex((note) => note.id === upTo);
          return notes.map((note, index) => (index <= end ? { ...note, unread: false } : note));
        };
        if (thread === "santa") {
          const notes = readUpTo(mail.santa.notes);
          return { ...mail, santa: { notes, unread: notes.filter((note) => note.unread).length } };
        }
        const notes = readUpTo(mail.person.notes);
        const unread = notes.filter((note) => note.unread).length;
        return { ...mail, person: { ...mail.person, notes, unread } };
      });
    },
  });
}

/**
 * Records that the person saw the notice that Elf Mail started fresh (`POST .../mail/seen`).
 * The screen keeps the notice for the rest of the visit.
 */
export function useSeenRestart(exchangeId: string) {
  const queryClient = useQueryClient();
  const key = elfMailQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: () => send("POST", `/exchanges/${exchangeId}/mail/seen`, undefined, Ok),
    onSuccess: () => {
      queryClient.setQueryData(key, (mail) => (mail ? { ...mail, restarted: false } : mail));
    },
  });
}

/** Records the one guess of the person for one clue (`POST .../mail/guesses`). */
export function useGuess(exchangeId: string) {
  const queryClient = useQueryClient();
  const key = elfMailQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: (body: GuessBody) =>
      send("POST", `/exchanges/${exchangeId}/mail/guesses`, body, Ok),
    // A read of the threads that is on its way would overwrite the change below.
    onMutate: () => queryClient.cancelQueries({ queryKey: key }),
    onSuccess: (_answer, body) => {
      queryClient.setQueryData(key, (mail) => {
        if (!mail) return mail;
        const notes = mail.santa.notes.map((note) =>
          note.id === body.clueId && note.clue
            ? { ...note, clue: { ...note.clue, guess: body.memberId } }
            : note,
        );
        return { ...mail, santa: { ...mail.santa, notes } };
      });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}
