import { Check, ChevronRight, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useHealth, useSession } from "@/lib/queries";

/**
 * The one page of the walking skeleton. It shows what the API answers, so that the path from the
 * web app through the API to the database is visible. The Today page replaces it in ticket 08.
 */
export function StatusPage() {
  const health = useHealth();
  const session = useSession();

  return (
    <>
      <header className="flex h-14.5 items-center gap-1 text-sm font-medium text-ink-3">
        <span>Secret Santa</span>
        <ChevronRight className="size-3" aria-hidden="true" />
        <span className="font-semibold text-ink">Status</span>
      </header>

      <div className="flex max-w-2xl flex-col gap-4">
        <h1 className="font-display text-3xl leading-[1.1] tracking-[-0.01em]">Status</h1>

        <Card>
          <CardContent>
            <dl className="divide-y divide-line">
              <Row label="API">
                {health.isPending ? (
                  <Skeleton className="h-5 w-24 rounded-full" />
                ) : health.isError ? (
                  <Badge variant="destructive">Not reached</Badge>
                ) : (
                  <Ok />
                )}
              </Row>
              <Row label="Database">
                {health.isPending ? (
                  <Skeleton className="h-5 w-24 rounded-full" />
                ) : health.isError ? (
                  <Badge variant="secondary">Unknown</Badge>
                ) : (
                  <Ok />
                )}
              </Row>
              <Row label="You">
                {session.isPending ? (
                  <Skeleton className="h-5 w-24 rounded-full" />
                ) : session.isError ? (
                  <Badge variant="secondary">Unknown</Badge>
                ) : session.data?.user ? (
                  <Badge variant="secondary">Signed in</Badge>
                ) : (
                  <Badge variant="secondary">Not signed in</Badge>
                )}
              </Row>
            </dl>

            {health.isError && (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => void health.refetch()}
              >
                <RotateCw data-icon="inline-start" aria-hidden="true" />
                Try again
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

/** One line of the status card. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <dt className="text-sm font-medium text-ink-2">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Ok() {
  return (
    <Badge className="bg-ok/15 text-ok">
      <Check aria-hidden="true" />
      Connected
    </Badge>
  );
}
