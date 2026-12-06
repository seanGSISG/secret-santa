import {
  type CreateIdeaBody,
  ExchangeDetail,
  ExchangeList,
  GiftStatusAnswer,
  type Idea,
  IdeaAnswer,
  IdeaBoughtAnswer,
  IdeaListAnswer,
  LinkPreview,
  type LinkPreviewBody,
  MyAssignmentAnswer,
  MyIdeasAnswer,
  PersonIdeasAnswer,
  type RankIdeasBody,
  type SantaIdea,
  type UpdateGiftStatusBody,
  type UpdateIdeaBody,
} from "@secret-santa/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type } from "arktype";
import { ApiError, get, send } from "./api";

/** The answer `{ ok: true }` of routes that delete or confirm a change. */
const Ok = type({ ok: "boolean" });

/** The exchanges of the signed-in person and their open invitations (`GET /api/exchanges`). */
export const activeExchangesQueryOptions = queryOptions({
  queryKey: ["exchanges"],
  queryFn: () => get("/exchanges", ExchangeList),
  refetchOnWindowFocus: false,
  staleTime: 60_000,
});

/** Reads the exchanges and open invitations of the signed-in person. */
export function useActiveExchanges() {
  return useQuery(activeExchangesQueryOptions);
}

/** The wishlist ideas of the signed-in person (`GET /api/exchanges/:id/ideas/mine`). */
export const myIdeasQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "ideas", "mine"],
    queryFn: () => get(`/exchanges/${exchangeId}/ideas/mine`, MyIdeasAnswer),
  });

/** Reads the signed-in person's own wishlist ideas for one exchange. */
export function useMyIdeas(exchangeId: string | undefined) {
  return useQuery({
    ...myIdeasQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/**
 * Reads Open Graph metadata for a shop link (`POST /api/link-preview`). A 429 answer throws
 * `ApiError` with `retryAfterSeconds`.
 */
export function useLinkPreview() {
  return useMutation({
    mutationFn: (body: LinkPreviewBody) => send("POST", "/link-preview", body, LinkPreview),
  });
}

/** Creates a wishlist idea (`POST /api/exchanges/:id/ideas`) and refreshes the list. */
export function useCreateIdea(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateIdeaBody) =>
      send("POST", `/exchanges/${exchangeId}/ideas`, body, IdeaAnswer),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: myIdeasQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: ["exchanges", exchangeId, "progress"],
      });
    },
  });
}

/** Updates one wishlist idea (`PATCH /api/ideas/:id`) and refreshes the list. */
export function useUpdateIdea(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateIdeaBody }) =>
      send("PATCH", `/ideas/${id}`, body, IdeaAnswer),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: myIdeasQueryOptions(exchangeId).queryKey,
      });
    },
  });
}

/** Removes one wishlist idea (`DELETE /api/ideas/:id`) and refreshes the list. */
export function useDeleteIdea(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => send("DELETE", `/ideas/${id}`, undefined, Ok),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: myIdeasQueryOptions(exchangeId).queryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: ["exchanges", exchangeId, "progress"],
      });
    },
  });
}

/**
 * Reorders all ideas of the signed-in person (`PUT /api/exchanges/:id/ideas/rank`). Updates
 * the cached list immediately, then refetches it when the request settles: the server order
 * replaces the guess on success and on failure, and no late answer overwrites a newer change.
 */
export function useRankIdeas(exchangeId: string) {
  const queryClient = useQueryClient();
  const queryKey = myIdeasQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: (body: RankIdeasBody) =>
      send("PUT", `/exchanges/${exchangeId}/ideas/rank`, body, IdeaListAnswer),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<MyIdeasAnswer>(queryKey);
      if (previous) {
        const byId = new Map<string, Idea>(previous.ideas.map((idea) => [idea.id, idea]));
        const reordered: Idea[] = [];
        for (const [index, id] of body.ids.entries()) {
          const item = byId.get(id);
          if (item) {
            reordered.push({ ...item, rank: index + 1 });
          }
        }
        if (reordered.length === previous.ideas.length) {
          queryClient.setQueryData<MyIdeasAnswer>(queryKey, {
            ...previous,
            ideas: reordered,
          });
        }
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

/** The detail of one exchange (`GET /api/exchanges/:id`). */
export const wishlistExchangeDetailQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "detail"],
    queryFn: () => get(`/exchanges/${exchangeId}`, ExchangeDetail),
  });

/** Reads the detail of one exchange when an id is known. */
export function useWishlistExchangeDetail(exchangeId: string | undefined) {
  return useQuery({
    ...wishlistExchangeDetailQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/**
 * The current draw assignment of the signed-in Santa (`GET /api/exchanges/:id/my-assignment`).
 * Refreshes on window focus like the person's ideas, so a new draw never pairs the new person
 * with the gift status of the previous one.
 */
export const wishlistMyAssignmentQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "my-assignment"],
    queryFn: () => get(`/exchanges/${exchangeId}/my-assignment`, MyAssignmentAnswer),
  });

/** Reads the signed-in Santa's assignment and gift status for one exchange. */
export function useWishlistMyAssignment(exchangeId: string | undefined) {
  return useQuery({
    ...wishlistMyAssignmentQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/**
 * The person a Santa buys for and their ideas (`GET /api/exchanges/:id/person/ideas`).
 * Does not retry 409 answers because 409 is the expected pre-draw state.
 */
export const personIdeasQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "person", "ideas"],
    queryFn: () => get(`/exchanges/${exchangeId}/person/ideas`, PersonIdeasAnswer),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 409) && failureCount < 2,
  });

/** Reads the Santa's person and their ranked wishlist ideas. */
export function usePersonIdeas(exchangeId: string | undefined) {
  return useQuery({
    ...personIdeasQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/**
 * Marks (`POST /api/ideas/:id/bought`) or unmarks (`DELETE /api/ideas/:id/bought`) one idea of
 * the Santa's person as bought. Updates that one idea in the cached list optimistically and
 * flips only that idea back on failure, so a failed toggle never undoes another idea's change.
 * A successful unmark also drops `boughtBefore`: the mark of an earlier Santa is gone.
 * The request names the person that the screen shows (`recipientMemberId`): when the Santa
 * has another person now, the API answers 409, and the hook refetches the assignment, the
 * person, and the progress, so the screen shows the new person.
 */
export function useSetIdeaBought(exchangeId: string) {
  const queryClient = useQueryClient();
  const queryKey = personIdeasQueryOptions(exchangeId).queryKey;
  const writeIdea = (ideaId: string, change: Partial<SantaIdea>) =>
    queryClient.setQueryData<PersonIdeasAnswer>(queryKey, (current) =>
      current
        ? {
            ...current,
            ideas: current.ideas.map((idea) =>
              idea.id === ideaId ? { ...idea, ...change } : idea,
            ),
          }
        : current,
    );
  return useMutation({
    mutationFn: ({
      ideaId,
      bought,
      recipientMemberId,
    }: {
      ideaId: string;
      bought: boolean;
      recipientMemberId: string;
    }) =>
      send(
        bought ? "POST" : "DELETE",
        `/ideas/${ideaId}/bought?recipient=${encodeURIComponent(recipientMemberId)}`,
        undefined,
        IdeaBoughtAnswer,
      ),
    onMutate: async ({ ideaId, bought }) => {
      await queryClient.cancelQueries({ queryKey });
      writeIdea(ideaId, { bought });
    },
    onError: (error, { ideaId, bought }) => {
      writeIdea(ideaId, { bought: !bought });
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({
          queryKey: wishlistMyAssignmentQueryOptions(exchangeId).queryKey,
        });
        void queryClient.invalidateQueries({ queryKey });
        void queryClient.invalidateQueries({ queryKey: ["exchanges", exchangeId, "progress"] });
      }
    },
    onSuccess: (answer, { ideaId }) => {
      writeIdea(ideaId, answer.bought ? { bought: true } : { bought: false, boughtBefore: false });
      void queryClient.invalidateQueries({
        queryKey: ["exchanges", exchangeId, "progress"],
      });
    },
  });
}

/**
 * Moves the Santa's gift status forward (`PUT /api/exchanges/:id/my-assignment/gift-status`).
 * The body names the person that the screen shows (`recipientMemberId`): when the Santa has
 * another person now, the API answers 409 and writes nothing.
 * When the request settles (success, 409, or any other failure) it refetches the assignment, the
 * person, and the progress instead of writing the answer into the cache: a new draw during the
 * request then shows the new person with their own status, and the refetch replaces any older
 * read in flight.
 */
export function useUpdateGiftStatus(exchangeId: string) {
  const queryClient = useQueryClient();
  const assignmentKey = wishlistMyAssignmentQueryOptions(exchangeId).queryKey;
  return useMutation({
    mutationFn: (body: UpdateGiftStatusBody & { recipientMemberId: string }) =>
      send("PUT", `/exchanges/${exchangeId}/my-assignment/gift-status`, body, GiftStatusAnswer),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: assignmentKey }),
        queryClient.invalidateQueries({ queryKey: personIdeasQueryOptions(exchangeId).queryKey }),
        queryClient.invalidateQueries({ queryKey: ["exchanges", exchangeId, "progress"] }),
      ]),
  });
}
