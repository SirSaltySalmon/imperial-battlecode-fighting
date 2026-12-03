// From nothing to an uploaded bot: the commands of docs/PARTICIPANTS.md, in order, for the chosen language.

import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { cn } from "@/lib/cn";
import { CodeBlock, Panel, TextLink } from "@/ui";
import { Install } from "./Install";
import { initCommand, LANGUAGES, loginCommand, parseLanguage, toolchainCommand, type Language } from "./logic";

/** Where the reader is: what the last step still needs differs. */
export type Stage = "signed-out" | "no-team";

function LanguagePicker({ value, onChange }: { value: Language; onChange: (l: Language) => void }) {
  return (
    <div role="group" aria-label="Language of the starter bot" className="flex rounded-sm border border-line p-0.5">
      {LANGUAGES.map((l) => (
        <button
          key={l.id}
          type="button"
          aria-pressed={value === l.id}
          onClick={() => onChange(l.id)}
          className={cn(
            "hit h-6 rounded-[2px] px-2 text-sm transition-colors duration-120 ease-out",
            value === l.id ? "bg-accent-soft font-medium text-accent-text" : "text-ink-2 hover:bg-wash hover:text-ink",
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 border-t border-line px-4 py-4 first:border-t-0">
      <span aria-hidden className="nums pt-px text-base font-medium text-ink-3">
        {n}
      </span>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        {children}
      </div>
    </li>
  );
}

function Prose({ children }: { children: ReactNode }) {
  return <p className="max-w-prose text-base text-ink-2">{children}</p>;
}

function C({ children }: { children: ReactNode }) {
  return (
    <code translate="no" className="text-ink">
      {children}
    </code>
  );
}

const UPLOAD_NEEDS: Record<Stage, ReactNode> = {
  "signed-out": (
    <>
      Uploading needs an account and a team. <TextLink to="/signup">Create an account</TextLink>, then create or join a team.
    </>
  ),
  "no-team": (
    <>
      Uploading needs a team: <TextLink to="/team">create one or join one</TextLink> with a code a member gives you.
    </>
  ),
};

export function QuickStart({ stage, className }: { stage: Stage; className?: string }) {
  const [params, setParams] = useSearchParams();
  const lang = parseLanguage(params.get("lang"));
  const setLang = (l: Language) =>
    setParams(
      (p) => {
        if (l === "rust") p.delete("lang");
        else p.set("lang", l);
        return p;
      },
      { replace: true, preventScrollReset: true },
    );
  const toolchain = toolchainCommand(lang);

  return (
    <Panel title="Quick start" description="From nothing to a bot on the ladder." actions={<LanguagePicker value={lang} onChange={setLang} />} flush className={className}>
      <ol>
        <Step n={1} title="Install ibc">
          <Prose>
            One binary builds your bot, plays matches on your machine and uploads to this server.
            {toolchain ? " Your language also needs its compiler for WebAssembly." : " Python needs nothing else: the interpreter runs inside the bot."}
          </Prose>
          <Install />
          {toolchain && <CodeBlock>{toolchain}</CodeBlock>}
        </Step>
        <Step n={2} title="Make a workspace">
          <Prose>
            Writes a starter bot in <C>bots/starter</C>, the SDK, the rules (<C>rules/duel.toml</C>) and the guides under <C>docs/</C>. Start
            with <C>docs/PARTICIPANTS.md</C>.
          </Prose>
          <CodeBlock>{initCommand(lang)}</CodeBlock>
        </Step>
        <Step n={3} title="Play a match on your machine">
          <Prose>
            A match is deterministic: the same bots and seed give the same result, so change the seed, the opponent or the side to learn
            something. <C>ibc report</C> prints every turn of the last match.
          </Prose>
          <CodeBlock>{"ibc build bots/starter\nibc run bots/starter bots/starter --seed 1"}</CodeBlock>
        </Step>
        <Step n={4} title="Sign in and upload">
          <Prose>{UPLOAD_NEEDS[stage]}</Prose>
          <CodeBlock>{`${loginCommand(window.location.origin)}\nibc submit bots/starter --live`}</CodeBlock>
        </Step>
      </ol>
    </Panel>
  );
}
