import {
  type CreateIdeaBody,
  ExchangeList,
  type Idea,
  IdeaAnswer,
  IdeaListAnswer,
  LinkPreview,
  type LinkPreviewBody,
  MyIdeasAnswer,
  type RankIdeasBody,
  type UpdateIdeaBody,
} from "@secret-santa/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type } from "arktype";
import { get, send } from "./api";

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
 * the cached list immediately and restores the previous order if the request fails.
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
      return { previous };
    },
    onError: (_error, _body, context) => {
      if (context?.previous) {
        queryClient.setQueryData<MyIdeasAnswer>(queryKey, context.previous);
      }
    },
    onSuccess: (answer) => {
      queryClient.setQueryData<MyIdeasAnswer>(queryKey, (current) => ({
        ideas: answer.ideas,
        boughtCount: current?.boughtCount ?? answer.ideas.filter((idea) => idea.bought).length,
      }));
    },
  });
}
