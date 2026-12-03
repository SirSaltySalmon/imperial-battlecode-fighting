import { Compass, Hammer } from "lucide-react";
import { Link, useRouteError } from "react-router";
import { Button, EmptyState, ErrorNotice, Page } from "@/ui";

export function NotFound() {
  return (
    <Page title="Page not found">
      <EmptyState
        icon={<Compass aria-hidden size={24} strokeWidth={1.5} />}
        title="There is no page at this address"
        action={
          <Button asChild>
            <Link to="/">Go to the overview</Link>
          </Button>
        }
      >
        The link may be old, or the address mistyped.
      </EmptyState>
    </Page>
  );
}

/** A page threw while rendering or loading its code. The shell stays; the page says what happened. */
export function RouteError() {
  const error = useRouteError();
  return (
    <Page title="Something went wrong">
      <ErrorNotice error={error} retry={() => window.location.reload()} title="This page could not be shown" />
    </Page>
  );
}

/** Stands in for a page that has not been built yet. */
export function Stub({ title }: { title: string }) {
  return (
    <Page title={title}>
      <EmptyState icon={<Hammer aria-hidden size={24} strokeWidth={1.5} />} title="This page is being rebuilt">
        It will be back shortly.
      </EmptyState>
    </Page>
  );
}
