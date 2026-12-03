// How to get `ibc`: the template repository, which carries it for every platform, and the archives of the
// release this server publishes (`GET distribution`) for anyone who wants exactly that version.

import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { useApi } from "@/lib/app-context";
import { safeUrl, shortId } from "@/lib/format";
import { CodeBlock, CopyButton, ErrorNotice, Mono, Skeleton, TD, TH, TR, Table } from "@/ui";

/** The template repository participants start from; its `setup.sh` puts `ibc` on PATH. */
const TEMPLATE_URL = "https://github.com/SirSaltySalmon/ibc-fighting-template";
const SETUP = `git clone ${TEMPLATE_URL}\ncd ibc-fighting-template\n./setup.sh        # Windows without bash: setup.cmd`;

export const distributionKey = ["home", "distribution"] as const;

/** The published release, or `null` when this server publishes none (a 404). */
function useDistribution() {
  const api = useApi();
  return useQuery({
    queryKey: distributionKey,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      try {
        return await api.distribution();
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
  });
}

export function Install() {
  const q = useDistribution();
  if (q.isPending) return <Skeleton className="h-11 w-full" />;
  if (q.isError) return <ErrorNotice error={q.error} retry={() => void q.refetch()} title="Could not load the downloads" />;
  const d = q.data;
  if (!d || d.artifacts.length === 0) return <CodeBlock>{SETUP}</CodeBlock>;
  return (
    <div className="flex flex-col gap-2">
      <CodeBlock>{SETUP}</CodeBlock>
      <p className="text-sm text-ink-3">
        Or download version <Mono>{d.version}</Mono> for your platform and put <Mono>ibc</Mono> on your path:
      </p>
      <div className="rounded-md border border-line">
        <Table label="Downloads of ibc">
          <thead>
            <tr>
              <TH>Platform</TH>
              <TH>Archive</TH>
              <TH>SHA-256</TH>
            </tr>
          </thead>
          <tbody>
            {d.artifacts.map((a) => {
              const url = safeUrl(a.url);
              const name = a.file;
              return (
                <TR key={a.target}>
                  <TD>
                    <Mono>{a.target}</Mono>
                  </TD>
                  <TD>
                    {url ? (
                      <a href={url} className="text-accent-text underline-offset-2 hover:underline">
                        {name}
                      </a>
                    ) : (
                      name
                    )}
                  </TD>
                  <TD>
                    <span className="inline-flex items-center gap-1">
                      <Mono title={a.sha256}>{shortId(a.sha256)}</Mono>
                      <CopyButton value={a.sha256} label="Copy SHA-256" />
                    </span>
                  </TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
