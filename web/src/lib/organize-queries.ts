import {
  AcceptedInvite,
  type AcceptInviteBody,
  AssignmentsAnswer,
  type CreateExchangeBody,
  DrawAnswer,
  type DrawBody,
  Exchange,
  Exclusion,
  type ExclusionBody,
  InviteLink,
  InviteMembersAnswer,
  type InviteMembersBody,
  type UpdateExchangeBody,
} from "@secret-santa/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

/** Creates a new exchange (`POST /api/exchanges`) and refreshes the exchange list. */
export function useCreateExchange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateExchangeBody) => send("POST", "/exchanges", body, ExchangeAnswer),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: exchangesQueryOptions.queryKey });
    },
  });
}

/** Updates exchange rules (`PATCH /api/exchanges/:id`) and refreshes exchange detail and list. */
export function useUpdateExchange(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateExchangeBody) =>
      send("PATCH", `/exchanges/${exchangeId}`, body, ExchangeAnswer),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: exchangeDetailQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({ queryKey: exchangesQueryOptions.queryKey });
    },
  });
}

/** Invites 1 to 50 email addresses (`POST /api/exchanges/:id/invites`). */
export function useInviteMembers(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: InviteMembersBody) =>
      send("POST", `/exchanges/${exchangeId}/invites`, body, InviteMembersAnswer),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: exchangeDetailQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: exchangeProgressQueryOptions(exchangeId).queryKey,
      });
    },
  });
}

/** Resends an invite email to an unaccepted member (`POST /api/exchanges/:id/members/:memberId/invite`). */
export function useResendInvite(exchangeId: string) {
  return useMutation({
    mutationFn: (memberId: string) =>
      send("POST", `/exchanges/${exchangeId}/members/${memberId}/invite`, undefined, Ok),
  });
}

/**
 * Generates a fresh personal invite URL for an unaccepted member
 * (`POST /api/exchanges/:id/members/:memberId/invite-link`). The raw URL is returned once.
 */
export function useCreateInviteLink(exchangeId: string) {
  return useMutation({
    mutationFn: (memberId: string) =>
      send(
        "POST",
        `/exchanges/${exchangeId}/members/${memberId}/invite-link`,
        undefined,
        InviteLink,
      ),
  });
}

/** Removes a member before the draw (`DELETE /api/exchanges/:id/members/:memberId`). */
export function useRemoveMember(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) =>
      send("DELETE", `/exchanges/${exchangeId}/members/${memberId}`, undefined, Ok),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: exchangeDetailQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: exchangeProgressQueryOptions(exchangeId).queryKey,
      });
    },
  });
}

/** Adds an exclusion pair (`POST /api/exchanges/:id/exclusions`). */
export function useAddExclusion(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ExclusionBody) =>
      send("POST", `/exchanges/${exchangeId}/exclusions`, body, ExclusionAnswer),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: exchangeDetailQueryOptions(exchangeId).queryKey,
      });
    },
  });
}

/** Removes an exclusion pair (`DELETE /api/exchanges/:id/exclusions/:exclusionId`). */
export function useRemoveExclusion(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (exclusionId: string) =>
      send("DELETE", `/exchanges/${exchangeId}/exclusions/${exclusionId}`, undefined, Ok),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: exchangeDetailQueryOptions(exchangeId).queryKey,
      });
    },
  });
}

/**
 * Runs the draw (`POST /api/exchanges/:id/draw`), with optional `confirm: true` after reveals.
 * The exchange is read again after a failure too: when the answer was lost, the page must show
 * whether the draw was saved before it offers a new try.
 */
export function useRunDraw(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: DrawBody = {}) =>
      send("POST", `/exchanges/${exchangeId}/draw`, body, DrawAnswer),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: exchangeDetailQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({ queryKey: exchangesQueryOptions.queryKey });
      void queryClient.invalidateQueries({
        queryKey: exchangeProgressQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: myAssignmentQueryOptions(exchangeId).queryKey,
      });
      void queryClient.removeQueries({
        queryKey: assignmentsQueryOptions(exchangeId).queryKey,
      });
    },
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
