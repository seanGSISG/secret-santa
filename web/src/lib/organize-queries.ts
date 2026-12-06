import {
  AcceptedInvite,
  type AcceptInviteBody,
  AfterDrawAnswer,
  AssignmentsAnswer,
  type CreateExchangeBody,
  DrawAnswer,
  type DrawBody,
  DrawPreview,
  type DrawPreviewBody,
  Exchange,
  Exclusion,
  type ExclusionBody,
  type InvitedMemberBody,
  InviteLink,
  InviteMembersAnswer,
  type InviteMembersBody,
  InvitePreview,
  type ResendInviteBody,
  type UpdateExchangeBody,
} from "@secret-santa/shared";
import {
  type QueryClient,
  type QueryKey,
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type } from "arktype";
import { get, send } from "./api";
import {
  exchangeDetailQueryOptions,
  exchangeProgressQueryOptions,
  exchangesQueryOptions,
  myAssignmentQueryOptions,
} from "./queries";

const Ok = type({ ok: "boolean" });
const ExchangeAnswer = type({ exchange: Exchange });
const ExclusionAnswer = type({ exclusion: Exclusion });
/** The answer of the member removal: `mailFailed` is there only after the draw. */
const RemovedMember = type({ ok: "boolean", "mailFailed?": "boolean" });

/**
 * All assignments of the current draw (`GET /api/exchanges/:id/assignments`).
 * Organizer only. Do not enable this query outside the hold-to-view screen so pairs are never
 * fetched eagerly. `gcTime: 0` drops the pairs from the cache when that screen closes.
 */
export const assignmentsQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "assignments"],
    queryFn: () => get(`/exchanges/${exchangeId}/assignments`, AssignmentsAnswer),
    refetchOnWindowFocus: false,
    gcTime: 0,
  });

/** Reads the organizer's assignments list only when `enabled` is true (hold-to-view open). */
export function useAssignments(exchangeId: string | undefined, enabled: boolean) {
  return useQuery({
    ...assignmentsQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined && enabled,
  });
}

/**
 * Marks queries as old and reads the ones on the screen again. Every change of Organize returns
 * this promise from `onSuccess` or `onSettled`. So the change stays pending, and its button
 * stays locked, until the page shows the state that the change made.
 */
function readAgain(queryClient: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** The key of every change that the organizer makes to one exchange. */
const organizeKey = (exchangeId: string) => ["organize", exchangeId] as const;
const drawKey = (exchangeId: string) => [...organizeKey(exchangeId), "draw"] as const;

/**
 * Tells whether a change of the organizer to this exchange is on the way: the request, or the
 * read that follows it. The buttons of Organize lock while this is true. The answer comes from
 * the mutation cache, so it survives a step change that unmounts the panel which began the change.
 */
export function useOrganizeBusy(exchangeId: string): boolean {
  return useIsMutating({ mutationKey: organizeKey(exchangeId) }) > 0;
}

/** The reads after a change of one member: the change can move the match of the organizer too. */
const memberChangeKeys = (exchangeId: string) => [
  exchangeDetailQueryOptions(exchangeId).queryKey,
  exchangeProgressQueryOptions(exchangeId).queryKey,
  myAssignmentQueryOptions(exchangeId).queryKey,
  assignmentsQueryOptions(exchangeId).queryKey,
];

/** Creates a new exchange (`POST /api/exchanges`) and reads the exchange list again. */
export function useCreateExchange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateExchangeBody) => send("POST", "/exchanges", body, ExchangeAnswer),
    onSuccess: () => readAgain(queryClient, [exchangesQueryOptions.queryKey]),
  });
}

/**
 * Updates exchange rules (`PATCH /api/exchanges/:id`) and reads the detail and the list again,
 * also after a refusal: a 409 says that a draw (Draw Night) came first.
 */
export function useUpdateExchange(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (body: UpdateExchangeBody) =>
      send("PATCH", `/exchanges/${exchangeId}`, body, ExchangeAnswer),
    onSettled: () =>
      readAgain(queryClient, [
        exchangeDetailQueryOptions(exchangeId).queryKey,
        exchangesQueryOptions.queryKey,
      ]),
  });
}

/**
 * Ends the exchange (`POST /api/exchanges/:id/end`). Nothing takes the end back. The exchange
 * is read again after a failure too: when the answer was lost, the page must show whether the
 * exchange ended.
 */
export function useEndExchange(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: () => send("POST", `/exchanges/${exchangeId}/end`, undefined, ExchangeAnswer),
    onSettled: () =>
      readAgain(queryClient, [
        exchangeDetailQueryOptions(exchangeId).queryKey,
        exchangesQueryOptions.queryKey,
      ]),
  });
}

/**
 * The time zone of this browser, for example `Europe/Berlin`. An invite request sends it, and the
 * invite mail shows the party time in it.
 */
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Invites 1 to 50 email addresses (`POST /api/exchanges/:id/invites`). */
export function useInviteMembers(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (body: Pick<InviteMembersBody, "emails">) =>
      send(
        "POST",
        `/exchanges/${exchangeId}/invites`,
        { ...body, timeZone: browserTimeZone() } satisfies InviteMembersBody,
        InviteMembersAnswer,
      ),
    onSuccess: () =>
      readAgain(queryClient, [
        exchangeDetailQueryOptions(exchangeId).queryKey,
        exchangeProgressQueryOptions(exchangeId).queryKey,
      ]),
  });
}

/** Resends an invite email to an unaccepted member (`POST /api/exchanges/:id/members/:memberId/invite`). */
export function useResendInvite(exchangeId: string) {
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (memberId: string) => resendInvite(exchangeId, memberId),
  });
}

/** The request of one resend: the time zone of the browser goes along for the dates of the mail. */
const resendInvite = (exchangeId: string, memberId: string) =>
  send(
    "POST",
    `/exchanges/${exchangeId}/members/${memberId}/invite`,
    { timeZone: browserTimeZone() } satisfies ResendInviteBody,
    Ok,
  );

/**
 * Resends the invite email to every member that `memberIds` names, as `useResendInvite`. It
 * settles when every request did, and fails when one of them failed.
 */
export function useResendInvites(exchangeId: string) {
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: async (memberIds: readonly string[]) => {
      const sent = await Promise.allSettled(
        memberIds.map((memberId) => resendInvite(exchangeId, memberId)),
      );
      const failed = sent.find((one) => one.status === "rejected");
      if (failed) throw failed.reason;
    },
  });
}

/**
 * Generates a fresh personal invite URL for an unaccepted member
 * (`POST /api/exchanges/:id/members/:memberId/invite-link`). The raw URL is returned once.
 */
export function useCreateInviteLink(exchangeId: string) {
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (memberId: string) =>
      send(
        "POST",
        `/exchanges/${exchangeId}/members/${memberId}/invite-link`,
        undefined,
        InviteLink,
      ),
  });
}

/**
 * Removes a member (`DELETE /api/exchanges/:id/members/:memberId`). After the draw the API
 * repairs the draw, and the answer says whether the mail to a Santa failed. A refusal can ask
 * for a new draw (`needsNewDraw` on the error). The exchange is read again after a refusal too,
 * because the API refuses a change of an exchange that changed in the meantime.
 */
export function useRemoveMember(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (memberId: string) =>
      send("DELETE", `/exchanges/${exchangeId}/members/${memberId}`, undefined, RemovedMember),
    onSettled: () => readAgain(queryClient, memberChangeKeys(exchangeId)),
  });
}

/**
 * Gives an invited person a name and an avatar colour
 * (`PATCH /api/exchanges/:id/members/:memberId`), and reads the members again, also after a
 * refusal: a 409 says that the person joined in the meantime. The person of the organizer can be
 * this one, so the reads are the ones of a member change.
 */
export function useNameInvitedMember(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: ({ memberId, ...body }: InvitedMemberBody & { memberId: string }) =>
      send("PATCH", `/exchanges/${exchangeId}/members/${memberId}`, body, Ok),
    onSettled: () => readAgain(queryClient, memberChangeKeys(exchangeId)),
  });
}

/**
 * Adds a person who accepted after the draw to the draw
 * (`POST /api/exchanges/:id/members/:memberId/add-to-draw`). The answer and the refusals are
 * as in `useRemoveMember`.
 */
export function useAddToDraw(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (memberId: string) =>
      send(
        "POST",
        `/exchanges/${exchangeId}/members/${memberId}/add-to-draw`,
        undefined,
        AfterDrawAnswer,
      ),
    onSettled: () => readAgain(queryClient, memberChangeKeys(exchangeId)),
  });
}

/** Adds an exclusion pair (`POST /api/exchanges/:id/exclusions`), and reads the exchange again. */
export function useAddExclusion(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (body: ExclusionBody) =>
      send("POST", `/exchanges/${exchangeId}/exclusions`, body, ExclusionAnswer),
    onSettled: () => readAgain(queryClient, [exchangeDetailQueryOptions(exchangeId).queryKey]),
  });
}

/**
 * Removes an exclusion pair (`DELETE /api/exchanges/:id/exclusions/:exclusionId`), and reads the
 * exchange again, also after a 409 of a draw that came first.
 */
export function useRemoveExclusion(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (exclusionId: string) =>
      send("DELETE", `/exchanges/${exchangeId}/exclusions/${exclusionId}`, undefined, Ok),
    onSettled: () => readAgain(queryClient, [exchangeDetailQueryOptions(exchangeId).queryKey]),
  });
}

/**
 * Asks for one preview of the draw (`POST /api/exchanges/:id/draw/preview`): a random valid draw
 * that keeps the pinned pairs, which the API saves nowhere. The answer names pairs, so the
 * screen keeps it in its own state and the mutation cache drops it at once (`gcTime: 0`). The
 * members are read again with each preview, so that the screen has a row for every pair.
 */
export function usePreviewDraw(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: organizeKey(exchangeId),
    mutationFn: (body: DrawPreviewBody) =>
      send("POST", `/exchanges/${exchangeId}/draw/preview`, body, DrawPreview),
    onSettled: () => readAgain(queryClient, [exchangeDetailQueryOptions(exchangeId).queryKey]),
    gcTime: 0,
  });
}

/**
 * Runs the draw (`POST /api/exchanges/:id/draw`), with optional `confirm: true` after reveals,
 * or with the `pairs` of a preview, which the draw then saves as they are.
 * The exchange is read again after a failure too: when the answer was lost, the page must show
 * whether the draw was saved before it offers a new try.
 */
export function useRunDraw(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: drawKey(exchangeId),
    mutationFn: (body: DrawBody = {}) =>
      send("POST", `/exchanges/${exchangeId}/draw`, body, DrawAnswer),
    onSettled: () =>
      readAgain(queryClient, [
        exchangeDetailQueryOptions(exchangeId).queryKey,
        exchangesQueryOptions.queryKey,
        exchangeProgressQueryOptions(exchangeId).queryKey,
        myAssignmentQueryOptions(exchangeId).queryKey,
        // An open hold-to-view screen reads the new pairs; a closed one keeps none (`gcTime: 0`).
        assignmentsQueryOptions(exchangeId).queryKey,
      ]),
  });
}

/** Accepts a personal invite link token (`POST /api/invites/accept`). */
export function useAcceptInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AcceptInviteBody) => send("POST", "/invites/accept", body, AcceptedInvite),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: exchangesQueryOptions.queryKey });
    },
  });
}

/**
 * Reads who invites to which exchange for an invite token, without a session
 * (`POST /api/invites/preview`). A used, old, or wrong token fails once, with no retry. Nothing
 * stays in the cache, so each visit asks the server again.
 */
export function useInvitePreview(token: string | undefined) {
  return useQuery({
    queryKey: ["invite-preview", token],
    queryFn: () => send("POST", "/invites/preview", { token }, InvitePreview),
    enabled: token !== undefined,
    retry: false,
    gcTime: 0,
  });
}
