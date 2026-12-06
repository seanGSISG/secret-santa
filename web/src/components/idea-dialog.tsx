import { Dialog } from "@base-ui/react/dialog";
import type { CreateIdeaBody, Idea, LinkPreview, UpdateIdeaBody } from "@secret-santa/shared";
import { cn } from "cn";
import { ArrowLeft, CircleAlert, Clock, Link2, Plus, TriangleAlert, Type, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IdeaThumbnail, isHttpsUrl } from "@/components/wishlist-shared";
import { ApiError } from "@/lib/api";
import {
  useCreateIdea,
  useDeleteIdea,
  useLinkPreview,
  useUpdateIdea,
} from "@/lib/wishlist-queries";

type PreviewStatus = "idle" | "reading" | "ready" | "no-title" | "unreadable";

type FieldErrors = {
  url?: string;
  title?: string;
  priceText?: string;
  note?: string;
};

type RateLimitState = {
  message: string;
  seconds: number;
};

/**
 * Dialog (desktop) and full-screen sheet (phone) for adding a new wishlist idea or editing an
 * existing one. Link ideas fetch Open Graph metadata through `POST /api/link-preview`; text ideas
 * never offer a link field. Displays 400 validation errors under the field and 429 countdowns
 * from `Retry-After`.
 *
 * @example
 * <IdeaDialog exchangeId={exchangeId} open={open} idea={editingIdea} onClose={close} />
 */
export function IdeaDialog({
  exchangeId,
  open,
  idea,
  sessionKey,
  onClose,
}: {
  exchangeId: string;
  open: boolean;
  idea: Idea | null;
  sessionKey: number;
  onClose: () => void;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-[rgb(5_8_7_/_74%)] max-lg:bg-page" />
        <Dialog.Viewport className="fixed inset-0 z-50 grid place-items-center p-6 max-lg:block max-lg:p-0">
          <Dialog.Popup
            className={cn(
              "relative w-full max-w-[560px] max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-2xl bg-surface-2 p-5.5 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong),0_40px_80px_-24px_rgb(0_0_0_/_95%)] outline-none",
              "max-lg:flex max-lg:h-dvh max-lg:max-h-dvh max-lg:max-w-none max-lg:flex-col max-lg:rounded-none max-lg:bg-[radial-gradient(120%_46%_at_82%_-8%,var(--color-page-glow)_0%,transparent_62%),var(--color-page)] max-lg:p-0 max-lg:shadow-none",
            )}
          >
            {open && (
              <IdeaDialogForm
                key={idea ? `edit-${idea.id}-${sessionKey}` : `add-${sessionKey}`}
                exchangeId={exchangeId}
                idea={idea}
                onClose={onClose}
              />
            )}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Inner form remounted on each open so local state starts fresh. */
function IdeaDialogForm({
  exchangeId,
  idea,
  onClose,
}: {
  exchangeId: string;
  idea: Idea | null;
  onClose: () => void;
}) {
  const isEdit = idea !== null;
  const [kind, setKind] = useState<"link" | "text">(idea?.kind ?? "link");
  const [url, setUrl] = useState(idea?.url ?? "");
  const [title, setTitle] = useState(idea?.title ?? "");
  const [priceText, setPriceText] = useState(idea?.priceText ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(idea?.imageUrl ?? null);
  const [note, setNote] = useState(idea?.note ?? "");
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>(
    idea?.kind === "link" ? "ready" : "idle",
  );
  const [previewReason, setPreviewReason] = useState<LinkPreview["reason"] | "error">(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [previewLimit, setPreviewLimit] = useState<RateLimitState | null>(null);
  const [submitLimit, setSubmitLimit] = useState<RateLimitState | null>(null);

  const linkPreview = useLinkPreview();
  const createIdea = useCreateIdea(exchangeId);
  const updateIdea = useUpdateIdea(exchangeId);

  const previewSeqRef = useRef(0);
  const lastFetchedUrlRef = useRef(idea?.url ?? "");
  const titleInputRef = useRef<HTMLInputElement>(null);
  const linkPreviewMutateRef = useRef(linkPreview.mutateAsync);
  linkPreviewMutateRef.current = linkPreview.mutateAsync;

  const isSubmitting = createIdea.isPending || updateIdea.isPending;

  // Tick down active 429 Retry-After counters once per second.
  useEffect(() => {
    if (previewLimit === null && submitLimit === null) return;
    const timer = window.setTimeout(() => {
      setPreviewLimit((current) =>
        current === null || current.seconds <= 1
          ? null
          : { ...current, seconds: current.seconds - 1 },
      );
      setSubmitLimit((current) =>
        current === null || current.seconds <= 1
          ? null
          : { ...current, seconds: current.seconds - 1 },
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [previewLimit, submitLimit]);

  // Move focus to the Title field when the shop provides no title or cannot be read.
  useEffect(() => {
    if (previewStatus === "no-title" || previewStatus === "unreadable") {
      titleInputRef.current?.focus();
    }
  }, [previewStatus]);

  const runPreview = (targetUrl: string) => {
    if (!isHttpsUrl(targetUrl)) return;
    if (targetUrl === lastFetchedUrlRef.current) return;

    lastFetchedUrlRef.current = targetUrl;
    const seq = previewSeqRef.current + 1;
    previewSeqRef.current = seq;
    // The picture belongs to the previous link: a new preview starts without one, so only
    // the picture of the new page can be saved against the new address. In add mode the
    // title and price start blank too; in edit mode the person keeps what they typed.
    setImageUrl(null);
    if (!isEdit) {
      setTitle("");
      setPriceText("");
    }
    setPreviewStatus("reading");
    setPreviewReason(null);
    setPreviewLimit(null);
    setFieldErrors((current) => ({ ...current, url: undefined }));

    void linkPreviewMutateRef
      .current({ url: targetUrl })
      .then((result) => {
        if (seq !== previewSeqRef.current) return;
        if (result.reason !== null) {
          setPreviewReason(result.reason);
          setPreviewStatus("unreadable");
          return;
        }
        setPreviewReason(null);
        setImageUrl(result.imageUrl);
        if (result.priceText !== null) {
          setPriceText(result.priceText);
        }
        if (result.title === null) {
          setPreviewStatus("no-title");
          return;
        }
        setTitle(result.title);
        setPreviewStatus("ready");
      })
      .catch((error: unknown) => {
        if (seq !== previewSeqRef.current) return;
        if (error instanceof ApiError && error.status === 429) {
          lastFetchedUrlRef.current = "";
          setPreviewLimit({
            message: error.message,
            seconds: error.retryAfterSeconds ?? 60,
          });
          setPreviewReason("error");
          setPreviewStatus("unreadable");
          return;
        }
        if (error instanceof ApiError && error.status === 400) {
          lastFetchedUrlRef.current = "";
          setFieldErrors((current) => ({ ...current, url: error.message }));
          setPreviewStatus(isEdit ? "ready" : "idle");
          return;
        }
        setPreviewReason("error");
        setPreviewStatus("unreadable");
      });
  };

  const runPreviewRef = useRef(runPreview);
  runPreviewRef.current = runPreview;

  // Debounce preview fetches when the person types or edits an https URL.
  useEffect(() => {
    if (kind !== "link") return;
    const trimmed = url.trim();
    if (trimmed === "") {
      previewSeqRef.current += 1;
      lastFetchedUrlRef.current = "";
      if (!isEdit) {
        setPreviewStatus("idle");
        setPreviewReason(null);
        setImageUrl(null);
        setTitle("");
        setPriceText("");
      }
      return;
    }
    if (!isHttpsUrl(trimmed) || trimmed === lastFetchedUrlRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      runPreviewRef.current(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [kind, url, isEdit]);

  const switchKind = (nextKind: "link" | "text") => {
    if (isEdit || nextKind === kind) return;
    previewSeqRef.current += 1;
    lastFetchedUrlRef.current = "";
    setKind(nextKind);
    setFieldErrors({});
    setFormError(null);
    setPreviewLimit(null);
    setSubmitLimit(null);
    if (nextKind === "text") {
      setPreviewStatus("idle");
      setPreviewReason(null);
    }
  };

  const canSubmit =
    !isSubmitting &&
    submitLimit === null &&
    previewStatus !== "reading" &&
    title.trim() !== "" &&
    (kind === "text" || url.trim() !== "");

  const handleMutationError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 400) {
      setFieldErrors(mapValidationError(error.message));
      return;
    }
    if (error instanceof ApiError && error.status === 429) {
      setSubmitLimit({
        message: error.message,
        seconds: error.retryAfterSeconds ?? 60,
      });
      return;
    }
    setFormError(
      error instanceof ApiError && error.message !== ""
        ? error.message
        : "Could not save this idea. Try again.",
    );
  };

  const submit = (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const trimmedTitle = title.trim();
    const trimmedNote = note.trim();
    const trimmedUrl = url.trim();
    const trimmedPrice = priceText.trim();

    if (kind === "link" && !isHttpsUrl(trimmedUrl)) {
      setFieldErrors({ url: "Enter an https address." });
      return;
    }
    if (trimmedTitle === "") {
      setFieldErrors({ title: "Enter a title for this idea." });
      return;
    }

    if (!isEdit) {
      const validImage = imageUrl !== null && isHttpsUrl(imageUrl) ? imageUrl : undefined;
      const body: CreateIdeaBody =
        kind === "link"
          ? {
              kind: "link",
              title: trimmedTitle,
              url: trimmedUrl,
              ...(validImage !== undefined ? { imageUrl: validImage } : {}),
              ...(trimmedPrice !== "" ? { priceText: trimmedPrice } : {}),
              ...(trimmedNote !== "" ? { note: trimmedNote } : {}),
            }
          : {
              kind: "text",
              title: trimmedTitle,
              ...(trimmedNote !== "" ? { note: trimmedNote } : {}),
            };
      createIdea.mutate(body, {
        onSuccess: onClose,
        onError: handleMutationError,
      });
      return;
    }

    const body: UpdateIdeaBody = {};
    if (trimmedTitle !== idea.title) body.title = trimmedTitle;
    if (trimmedNote !== idea.note) body.note = trimmedNote;
    if (idea.kind === "link") {
      // The picture follows the link: a changed link sends the picture of its preview, or
      // `null` to clear the old one; an unchanged link keeps its picture.
      if (trimmedUrl !== (idea.url ?? "")) {
        body.url = trimmedUrl;
        body.imageUrl = imageUrl !== null && isHttpsUrl(imageUrl) ? imageUrl : null;
      }
      if (trimmedPrice !== (idea.priceText ?? "")) {
        body.priceText = trimmedPrice;
      }
    }

    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }

    updateIdea.mutate(
      { id: idea.id, body },
      {
        onSuccess: onClose,
        onError: handleMutationError,
      },
    );
  };

  const heading = isEdit ? "Edit idea" : "Add idea";
  const desktopSubmitLabel = isSubmitting ? "Saving…" : isEdit ? "Save changes" : "Add idea";
  const phoneSubmitLabel = isSubmitting ? "Saving…" : isEdit ? "Save" : "Add";

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col max-lg:min-h-dvh max-lg:flex-1 max-lg:pt-[env(safe-area-inset-top)]"
    >
      {/* Phone pushed-page header */}
      <div className="grid min-h-14 flex-none grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-2 px-3.5 lg:hidden">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Back"
          className="justify-self-start"
          onClick={onClose}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <Dialog.Title className="truncate text-center text-lg font-semibold text-ink">
          {heading}
        </Dialog.Title>
        <Button
          type="submit"
          variant="ghost"
          disabled={!canSubmit}
          className="px-2.5 text-sm font-semibold text-primary hover:bg-surface-2 hover:text-primary disabled:bg-transparent disabled:text-ink-2 disabled:shadow-none max-lg:min-w-11"
        >
          {phoneSubmitLabel}
        </Button>
      </div>

      {/* Desktop modal header */}
      <div className="hidden lg:block">
        <Dialog.Close
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close"
              className="absolute top-3 right-3"
            />
          }
        >
          <X aria-hidden="true" />
        </Dialog.Close>
        <Dialog.Title className="pr-10 text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
          {heading}
        </Dialog.Title>
      </div>

      <div className="mt-4 flex flex-col gap-3.5 max-lg:mt-0 max-lg:flex-1 max-lg:overflow-y-auto max-lg:px-3.5 max-lg:pt-1 max-lg:pb-[max(2rem,env(safe-area-inset-bottom))]">
        {!isEdit && (
          <div
            role="radiogroup"
            aria-label="Idea type"
            className="flex gap-0.5 rounded-xl bg-panel p-1 shadow-[inset_0_0_0_1px_var(--color-line)]"
          >
            <SegmentButton selected={kind === "link"} onClick={() => switchKind("link")}>
              <Link2 className="size-3.5" aria-hidden="true" />
              Link
            </SegmentButton>
            <SegmentButton selected={kind === "text"} onClick={() => switchKind("text")}>
              <Type className="size-3.5" aria-hidden="true" />
              Text
            </SegmentButton>
          </div>
        )}

        {submitLimit && <RateLimitAlert limit={submitLimit} />}
        {formError && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">Could not save idea</AlertTitle>
            <AlertDescription className="text-base">{formError}</AlertDescription>
          </Alert>
        )}

        <div className="grid min-w-0 gap-3">
          {kind === "text" ? (
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="idea-text-title" className="text-sm font-medium text-ink-2">
                Title
              </Label>
              <Input
                id="idea-text-title"
                value={title}
                placeholder="For example: a day trip to the coast"
                aria-invalid={fieldErrors.title !== undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (fieldErrors.title) {
                    setFieldErrors((current) => ({ ...current, title: undefined }));
                  }
                }}
              />
              {fieldErrors.title && <FieldError>{fieldErrors.title}</FieldError>}
            </div>
          ) : (
            <>
              <div className="grid min-w-0 gap-1.5">
                {isEdit && (
                  <Label htmlFor="idea-link-url" className="text-sm font-medium text-ink-2">
                    Link
                  </Label>
                )}
                <Input
                  id="idea-link-url"
                  type="url"
                  inputMode="url"
                  value={url}
                  placeholder="Paste a link from any shop"
                  aria-label="Link"
                  aria-invalid={fieldErrors.url !== undefined}
                  onChange={(event) => {
                    const nextUrl = event.target.value.trim();
                    // A changed address drops the preview in flight, so a late answer for the
                    // old address cannot fill the form, and blocks Save until the new one is read.
                    if (nextUrl !== url.trim()) {
                      previewSeqRef.current += 1;
                      lastFetchedUrlRef.current = "";
                      setPreviewReason(null);
                      setPreviewStatus(isHttpsUrl(nextUrl) ? "reading" : isEdit ? "ready" : "idle");
                    }
                    setUrl(event.target.value);
                    if (fieldErrors.url) {
                      setFieldErrors((current) => ({ ...current, url: undefined }));
                    }
                  }}
                  onPaste={(event) => {
                    const pasted = event.clipboardData.getData("text").trim();
                    if (isHttpsUrl(pasted)) {
                      event.preventDefault();
                      setUrl(pasted);
                      runPreview(pasted);
                    }
                  }}
                  onBlur={() => {
                    const trimmed = url.trim();
                    if (trimmed === "") return;
                    if (!isHttpsUrl(trimmed)) {
                      setFieldErrors((current) => ({
                        ...current,
                        url: "Enter an https address.",
                      }));
                      return;
                    }
                    runPreview(trimmed);
                  }}
                />
                {fieldErrors.url && <FieldError>{fieldErrors.url}</FieldError>}
              </div>

              {previewStatus === "reading" && (
                <div
                  role="status"
                  aria-label="Reading the shop page"
                  className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3 rounded-xl bg-panel p-3 shadow-[inset_0_0_0_1px_var(--color-line)] max-lg:grid-cols-[3rem_minmax(0,1fr)]"
                >
                  <span
                    className="size-14 animate-pulse rounded-lg bg-surface-2 max-lg:size-12"
                    aria-hidden="true"
                  />
                  <div className="grid min-w-0 gap-2.5">
                    <span
                      className="block h-[18px] w-[70%] animate-pulse rounded-sm bg-surface-2"
                      aria-hidden="true"
                    />
                    <span
                      className="block h-10 w-[92%] animate-pulse rounded-sm bg-surface-2"
                      aria-hidden="true"
                    />
                    <p className="flex items-center gap-2.5 text-sm text-ink-2">
                      <span className="spinner" aria-hidden="true" />
                      Reading the shop page…
                    </p>
                  </div>
                </div>
              )}

              {(previewStatus === "ready" ||
                previewStatus === "no-title" ||
                previewStatus === "unreadable") && (
                <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3 rounded-xl bg-panel p-3 shadow-[inset_0_0_0_1px_var(--color-line)] max-lg:grid-cols-[3rem_minmax(0,1fr)]">
                  <IdeaThumbnail
                    imageUrl={imageUrl}
                    kind="link"
                    size="preview"
                    fallback={
                      previewStatus === "no-title" || previewStatus === "unreadable"
                        ? "image-off"
                        : "kind"
                    }
                  />
                  <div className="grid min-w-0 gap-2.5">
                    {previewLimit ? (
                      <RateLimitAlert limit={previewLimit} />
                    ) : previewStatus === "unreadable" ? (
                      <Alert variant="destructive">
                        <TriangleAlert aria-hidden="true" />
                        <AlertTitle className="text-base font-semibold">
                          We could not read that link
                        </AlertTitle>
                        <AlertDescription className="text-base">
                          {previewReason === "timeout"
                            ? "The shop did not answer in time. Check the link, or type a title."
                            : "Check the link, or type a title."}
                        </AlertDescription>
                      </Alert>
                    ) : null}

                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="idea-link-title" className="text-sm font-medium text-ink-2">
                        Title
                      </Label>
                      <Input
                        ref={titleInputRef}
                        id="idea-link-title"
                        value={title}
                        placeholder="Type a title"
                        aria-invalid={fieldErrors.title !== undefined}
                        onChange={(event) => {
                          setTitle(event.target.value);
                          if (fieldErrors.title) {
                            setFieldErrors((current) => ({ ...current, title: undefined }));
                          }
                        }}
                      />
                      {fieldErrors.title && <FieldError>{fieldErrors.title}</FieldError>}
                    </div>

                    <div className="grid min-w-0 gap-1.5">
                      <Label htmlFor="idea-link-price" className="text-sm font-medium text-ink-2">
                        Price
                      </Label>
                      <Input
                        id="idea-link-price"
                        value={priceText}
                        placeholder="Optional"
                        aria-invalid={fieldErrors.priceText !== undefined}
                        onChange={(event) => {
                          setPriceText(event.target.value);
                          if (fieldErrors.priceText) {
                            setFieldErrors((current) => ({ ...current, priceText: undefined }));
                          }
                        }}
                      />
                      {fieldErrors.priceText && <FieldError>{fieldErrors.priceText}</FieldError>}
                    </div>

                    {previewStatus === "no-title" && (
                      <p role="status" className="text-xs text-ink-2">
                        {imageUrl !== null
                          ? "The shop sent no title. Type a title."
                          : "The shop sent no title and no picture. Type a title."}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="idea-note" className="text-sm font-medium text-ink-2">
              Note
            </Label>
            <Input
              id="idea-note"
              value={note}
              placeholder="Size, colour, a detail"
              aria-invalid={fieldErrors.note !== undefined}
              onChange={(event) => {
                setNote(event.target.value);
                if (fieldErrors.note) {
                  setFieldErrors((current) => ({ ...current, note: undefined }));
                }
              }}
            />
            {fieldErrors.note && <FieldError>{fieldErrors.note}</FieldError>}
          </div>
        </div>
      </div>

      {/* Desktop modal footer actions */}
      <div className="mt-5 hidden flex-wrap justify-end gap-2 lg:flex">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {isSubmitting ? (
            <span className="spinner" aria-hidden="true" />
          ) : !isEdit ? (
            <Plus data-icon="inline-start" aria-hidden="true" />
          ) : null}
          {desktopSubmitLabel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Confirmation dialog for removing one wishlist idea (`DELETE /api/ideas/:id`). Uses the filled
 * destructive button from the approved mock and stacks full-width actions on a phone.
 *
 * @example
 * <RemoveIdeaDialog exchangeId={exchangeId} idea={removing} onClose={() => setRemoving(null)} />
 */
export function RemoveIdeaDialog({
  exchangeId,
  idea,
  onClose,
}: {
  exchangeId: string;
  idea: Idea | null;
  onClose: () => void;
}) {
  const removeIdea = useDeleteIdea(exchangeId);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Every way out clears the error, so a later confirmation starts without an old failure.
  const close = () => {
    setErrorMessage(null);
    onClose();
  };

  const confirmRemove = () => {
    if (!idea) return;
    setErrorMessage(null);
    removeIdea.mutate(idea.id, {
      onSuccess: close,
      onError: (error) => {
        setErrorMessage(
          error instanceof ApiError && error.message !== ""
            ? error.message
            : "Could not remove this idea. Try again.",
        );
      },
    });
  };

  return (
    <Dialog.Root
      open={idea !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !removeIdea.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-[rgb(5_8_7_/_74%)]" />
        <Dialog.Viewport className="fixed inset-0 z-50 grid place-items-center p-6 max-lg:place-items-start max-lg:justify-items-center max-lg:px-5 max-lg:pt-21">
          <Dialog.Popup className="relative w-full max-w-[480px] rounded-2xl bg-surface-2 p-5.5 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong),0_40px_80px_-24px_rgb(0_0_0_/_95%)] outline-none max-lg:p-5">
            <Dialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close"
                  className="absolute top-3 right-3"
                  disabled={removeIdea.isPending}
                />
              }
            >
              <X aria-hidden="true" />
            </Dialog.Close>

            <Dialog.Title className="pr-10 text-xl leading-[1.15] font-semibold tracking-[-0.015em] break-words text-ink max-lg:pr-12">
              {idea ? `Remove “${idea.title}”?` : "Remove idea?"}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-base text-ink-2">
              Your Santa sees the change at once.
            </Dialog.Description>

            {errorMessage && (
              <div className="mt-4">
                <Alert variant="destructive">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle className="text-base font-semibold">Could not remove idea</AlertTitle>
                  <AlertDescription className="text-base">{errorMessage}</AlertDescription>
                </Alert>
              </div>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2 max-lg:flex-col-reverse max-lg:[&>button]:w-full">
              <Button type="button" variant="ghost" disabled={removeIdea.isPending} onClick={close}>
                Keep idea
              </Button>
              <Button
                type="button"
                variant="destructive-fill"
                disabled={removeIdea.isPending}
                onClick={confirmRemove}
              >
                {removeIdea.isPending && <span className="spinner" aria-hidden="true" />}
                {removeIdea.isPending ? "Removing…" : "Remove"}
              </Button>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** One option of the Link / Text segmented switch, backed by a native radio input. */
function SegmentButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "relative inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-medium transition-colors select-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring max-lg:min-h-11",
        selected
          ? "bg-surface-2 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
          : "text-ink-2 hover:text-ink",
      )}
    >
      <input
        type="radio"
        name="idea-kind"
        className="sr-only"
        checked={selected}
        onChange={onClick}
      />
      {children}
    </label>
  );
}

/** Inline error message below one form field. */
function FieldError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-sm font-medium text-destructive">
      <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Destructive alert for a 429 rate-limit response with live `Retry-After` countdown. */
function RateLimitAlert({ limit }: { limit: RateLimitState }) {
  return (
    <Alert variant="destructive">
      <Clock aria-hidden="true" />
      <AlertTitle className="text-base font-semibold">Too many requests</AlertTitle>
      <AlertDescription className="text-base">
        {limit.message} Try again in {limit.seconds} s.
      </AlertDescription>
    </Alert>
  );
}

/** Maps a 400 validation message from the API to the matching form field. */
function mapValidationError(message: string): FieldErrors {
  const lower = message.toLowerCase();
  if (
    lower.includes("url") ||
    lower.includes("https") ||
    lower.includes("address") ||
    lower.includes("link")
  ) {
    return { url: message };
  }
  if (lower.includes("price")) {
    return { priceText: message };
  }
  if (lower.includes("note")) {
    return { note: message };
  }
  return { title: message };
}
